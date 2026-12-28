import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

/**
 * Migration + Konsistenzprüfung: members.status -> trackingStatus/exitReason
 * (idempotent – konsistente Docs werden übersprungen, inkonsistente bei
 * --execute auf den kanonischen Soll-Zustand korrigiert).
 *
 * Kanonischer Soll-Zustand je Member:
 *   - Guild-Membership vorhanden (guilds/guildIds nicht leer) -> TRACKED,
 *     exitReason muss fehlen/null sein.
 *   - Keine Guild-Membership -> UNTRACKED + exitReason LEFT/KICKED
 *     (Ableitung: Alt-status INACTIVE_KICKED/INACTIVE_LEFT, sonst vorhandener
 *     gültiger exitReason, sonst LEFT).
 * Zusätzlich wird das Legacy-Feld `status` konsistent mitgeführt
 * (TRACKED->ACTIVE, UNTRACKED/LEFT->INACTIVE_LEFT,
 *  UNTRACKED/KICKED->INACTIVE_KICKED) und `isAllianceMember` gegen die
 * Guild-Einträge (isAllianceGuild-Flag) geprüft.
 * guilds-vs-guildIds-Mismatches werden nur als Warnung gemeldet, nicht
 * automatisch harmonisiert.
 *
 * Aufruf (nur in Umgebung mit Node + Firebase-Credentials, z. B. Cloud Shell):
 *   npx tsx scripts/migrate-tracking-status.ts --check    # rein lesend, Exit 1 bei Fehlern
 *   npx tsx scripts/migrate-tracking-status.ts            # Dry-Run: zeigt geplante Updates
 *   npx tsx scripts/migrate-tracking-status.ts --execute  # schreibt wirklich
 *
 * Das alte Feld `status` wird NICHT gelöscht (Rollback-Fenster); das Löschen
 * erfolgt in einem späteren Schritt, sobald alle Leser umgestellt sind.
 */

async function initDb() {
  try {
    await import("dotenv/config");
  } catch {
    // ADC in Cloud Shell / App Hosting braucht kein dotenv
  }
  if (!getApps().length) {
    if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_PROJECT_ID) {
      initializeApp({
        credential: cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
        }),
      });
    } else {
      initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || "frog-alliance-manager" });
    }
  }
  return getFirestore();
}

type TrackingStatus = "TRACKED" | "UNTRACKED";
type ExitReason = "LEFT" | "KICKED";

interface MemberExpectation {
  trackingStatus: TrackingStatus;
  /** null = Feld muss fehlen/null sein */
  exitReason: ExitReason | null;
  legacyStatus: string;
  isAllianceMember: boolean;
  hasGuilds: boolean;
}

function deriveExpectation(data: any): MemberExpectation {
  const guildsArr: any[] = Array.isArray(data.guilds) ? data.guilds : [];
  const guildIdsArr: string[] = Array.isArray(data.guildIds) ? data.guildIds : [];
  const hasGuilds = guildsArr.length > 0 || guildIdsArr.length > 0;

  let exitReason: ExitReason | null = null;
  if (!hasGuilds) {
    if (data.status === "INACTIVE_KICKED") exitReason = "KICKED";
    else if (data.status === "INACTIVE_LEFT") exitReason = "LEFT";
    else if (data.exitReason === "LEFT" || data.exitReason === "KICKED") exitReason = data.exitReason;
    else exitReason = "LEFT";
  }

  const trackingStatus: TrackingStatus = hasGuilds ? "TRACKED" : "UNTRACKED";
  const legacyStatus =
    trackingStatus === "TRACKED"
      ? "ACTIVE"
      : exitReason === "KICKED"
        ? "INACTIVE_KICKED"
        : "INACTIVE_LEFT";

  const isAllianceMember = guildsArr.some((g: any) => g?.isAllianceGuild === true);

  return { trackingStatus, exitReason, legacyStatus, isAllianceMember, hasGuilds };
}

interface MemberIssue {
  docId: string;
  accountName: string;
  problems: string[];
  expected: MemberExpectation;
  actual: {
    trackingStatus?: string;
    exitReason?: string | null;
    status?: string;
    isAllianceMember?: boolean;
  };
  warnings: string[];
  update: Record<string, unknown> | null;
}

function evaluateMember(docId: string, data: any): MemberIssue {
  const problems: string[] = [];
  const warnings: string[] = [];
  const expected = deriveExpectation(data);
  const trackingStatus = data.trackingStatus as string | undefined;
  const exitReason = (data.exitReason ?? null) as string | null;
  const legacyStatus = data.status as string | undefined;
  const isAllianceMember = data.isAllianceMember as boolean | undefined;

  // --- trackingStatus ---
  if (trackingStatus !== "TRACKED" && trackingStatus !== "UNTRACKED") {
    problems.push(`trackingStatus fehlt/ungültig (${trackingStatus ?? "—"}), erwartet ${expected.trackingStatus}`);
  } else if (trackingStatus !== expected.trackingStatus) {
    problems.push(
      `trackingStatus=${trackingStatus}, erwartet ${expected.trackingStatus} (Guild-Membership: ${expected.hasGuilds ? "vorhanden" : "keine"})`
    );
  }

  // --- exitReason ---
  if (expected.exitReason === null) {
    if (exitReason !== null && exitReason !== undefined) {
      problems.push(`exitReason=${exitReason} gesetzt bei TRACKED, muss leer sein`);
    }
  } else {
    if (exitReason !== "LEFT" && exitReason !== "KICKED") {
      problems.push(`exitReason fehlt/ungültig (${exitReason ?? "—"}), erwartet ${expected.exitReason}`);
    } else if (exitReason !== expected.exitReason) {
      problems.push(`exitReason=${exitReason}, erwartet ${expected.exitReason}`);
    }
  }

  // --- Legacy status ---
  if (legacyStatus === undefined || legacyStatus === null || legacyStatus === "") {
    warnings.push("Legacy-Feld status fehlt (wird im Reparaturlauf gesetzt)");
  } else if (legacyStatus !== expected.legacyStatus) {
    problems.push(`status=${legacyStatus}, erwartet ${expected.legacyStatus}`);
  }

  // --- isAllianceMember ---
  if (typeof isAllianceMember === "boolean" && isAllianceMember !== expected.isAllianceMember) {
    problems.push(
      `isAllianceMember=${isAllianceMember}, erwartet ${expected.isAllianceMember} (Guild-Einträge mit isAllianceGuild)`
    );
  }

  // --- Guild-Array-Konsistenz (nur Warnung) ---
  const guildsArr: any[] = Array.isArray(data.guilds) ? data.guilds : [];
  const guildIdsArr: string[] = Array.isArray(data.guildIds) ? data.guildIds : [];
  if (guildsArr.length === 0 && guildIdsArr.length > 0) {
    warnings.push("guilds leer, guildIds nicht leer");
  } else if (guildsArr.length > 0 && guildIdsArr.length === 0) {
    warnings.push("guilds nicht leer, guildIds leer");
  }

  // --- Update bauen (nur geänderte Felder) ---
  let update: Record<string, unknown> | null = null;
  const upd: Record<string, unknown> = {};
  if (trackingStatus !== expected.trackingStatus) upd.trackingStatus = expected.trackingStatus;
  if (expected.exitReason === null) {
    if (exitReason !== null && exitReason !== undefined) upd.exitReason = FieldValue.delete();
  } else if (exitReason !== expected.exitReason) {
    upd.exitReason = expected.exitReason;
  }
  if (legacyStatus !== expected.legacyStatus) upd.status = expected.legacyStatus;
  if (typeof isAllianceMember === "boolean" && isAllianceMember !== expected.isAllianceMember) {
    upd.isAllianceMember = expected.isAllianceMember;
  }
  if (Object.keys(upd).length > 0) update = upd;

  return {
    docId,
    accountName: String(data.accountName || "—"),
    problems,
    warnings,
    expected,
    actual: { trackingStatus, exitReason, status: legacyStatus, isAllianceMember },
    update,
  };
}

async function main() {
  const check = process.argv.includes("--check");
  const execute = process.argv.includes("--execute") && !check;
  const db = await initDb();

  console.log(
    check
      ? "🔍 Konsistenzprüfung (nur lesend, keine Writes)"
      : execute
        ? "🚀 Migration/Reparatur (AUSFÜHRUNG – Writes aktiv)"
        : "🔍 Dry-Run (keine Writes; mit --execute scharf schalten, mit --check nur prüfen)"
  );

  const snap = await db.collection("members").get();
  console.log(`👥 ${snap.size} Member gefunden`);

  let okCount = 0;
  let warnOnlyCount = 0;
  let errorCount = 0;
  let plannedUpdates = 0;

  const categoryCounts = new Map<string, number>();
  const bump = (key: string) => categoryCounts.set(key, (categoryCounts.get(key) ?? 0) + 1);

  let batch = db.batch();
  let ops = 0;
  const flush = async () => {
    if (ops === 0) return;
    if (execute) await batch.commit();
    batch = db.batch();
    ops = 0;
  };

  for (const doc of snap.docs) {
    const data = doc.data() as any;
    const issue = evaluateMember(doc.id, data);

    for (const w of issue.warnings) {
      console.log(`⚠ [${issue.docId}] ${issue.accountName}: ${w}`);
    }

    if (issue.problems.length === 0 && !issue.update) {
      if (issue.warnings.length > 0) warnOnlyCount++;
      else okCount++;
      continue;
    }

    errorCount++;
    console.log(
      `✗ [${issue.docId}] ${issue.accountName}` +
        ` | Ist: tracking=${issue.actual.trackingStatus ?? "—"} exit=${issue.actual.exitReason ?? "—"} status=${issue.actual.status ?? "—"} alliance=${issue.actual.isAllianceMember ?? "—"}` +
        ` → Soll: ${issue.expected.trackingStatus}/${issue.expected.exitReason ?? "∅"}`
    );
    for (const p of issue.problems) console.log(`    - ${p}`);

    if (issue.update) {
      plannedUpdates++;
      const keys: string[] = [];
      if ("trackingStatus" in issue.update) keys.push("trackingStatus");
      if ("exitReason" in issue.update) keys.push("exitReason");
      if ("status" in issue.update) keys.push("status");
      if ("isAllianceMember" in issue.update) keys.push("isAllianceMember");
      for (const k of keys) bump(k);

      if (execute) {
        batch.update(doc.ref, issue.update);
        ops++;
        if (ops >= 400) await flush();
      }
    }
  }
  await flush();

  console.log("—");
  console.log(`✅ Konsistent: ${okCount}`);
  console.log(`⚠ Nur Warnungen: ${warnOnlyCount}`);
  console.log(`❌ Fehler (inkonsistent): ${errorCount}`);
  console.log(`🛠 Geplante Updates: ${plannedUpdates}${execute ? " (geschrieben)" : ""}`);
  if (categoryCounts.size > 0) {
    console.log("📊 Verteilung der zu korrigierenden Felder:");
    for (const [k, v] of [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`   - ${k}: ${v}`);
    }
  }

  if (check) {
    if (errorCount > 0) {
      console.log("ℹ --check: Fehler gefunden (Repo-Exit 1). Reparatur mit --execute.");
      process.exit(1);
    }
    console.log("ℹ --check: keine Fehler.");
    process.exit(0);
  }

  if (!execute && plannedUpdates > 0) {
    console.log("ℹ Dry-Run – nichts geschrieben. Mit --execute erneut starten.");
  }
  if (execute && plannedUpdates > 0) {
    console.log("ℹ Reparatur geschrieben. Erneut --check laufen lassen zur Bestätigung.");
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
