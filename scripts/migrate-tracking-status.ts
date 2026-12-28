import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

/**
 * Migration members.status -> trackingStatus/exitReason
 * (einmalig; idempotent – Docs mit trackingStatus werden übersprungen).
 *
 * Mapping:
 *   ACTIVE          -> TRACKED,        exitReason: null (löschen)
 *   INACTIVE_LEFT   -> UNTRACKED,      exitReason: LEFT
 *   INACTIVE_KICKED -> UNTRACKED,      exitReason: KICKED
 *   (unbekannt/leer) -> TRACKED, falls guilds nicht leer, sonst UNTRACKED+LEFT
 *
 * Aufruf (nur in Umgebung mit Node + Firebase-Credentials, z. B. Cloud Shell):
 *   npx tsx scripts/migrate-tracking-status.ts            # Dry-Run (Default)
 *   npx tsx scripts/migrate-tracking-status.ts --execute  # schreibt wirklich
 *
 * Das alte Feld `status` wird bewusst NICHT gelöscht (Rollback-Fenster);
 * das Löschen erfolgt in einem späteren Schritt, sobald alle Leser umgestellt sind.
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

async function main() {
  const execute = process.argv.includes("--execute");
  const db = await initDb();

  console.log(execute ? "🚀 Migration (AUSFÜHRUNG – Writes aktiv)" : "🔍 Dry-Run (keine Writes; mit --execute scharf schalten)");

  const snap = await db.collection("members").get();
  console.log(`👥 ${snap.size} Member gefunden`);

  let tracked = 0;
  let untrackedLeft = 0;
  let untrackedKicked = 0;
  let alreadyMigrated = 0;
  let skipped = 0;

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
    if (data.trackingStatus === "TRACKED" || data.trackingStatus === "UNTRACKED") {
      alreadyMigrated++;
      continue;
    }

    let update: Record<string, unknown> | null = null;
    switch (data.status) {
      case "ACTIVE":
        update = { trackingStatus: "TRACKED", exitReason: FieldValue.delete() };
        tracked++;
        break;
      case "INACTIVE_LEFT":
        update = { trackingStatus: "UNTRACKED", exitReason: "LEFT" };
        untrackedLeft++;
        break;
      case "INACTIVE_KICKED":
        update = { trackingStatus: "UNTRACKED", exitReason: "KICKED" };
        untrackedKicked++;
        break;
      default: {
        const hasGuilds = Array.isArray(data.guilds) && data.guilds.length > 0;
        update = hasGuilds
          ? { trackingStatus: "TRACKED", exitReason: FieldValue.delete() }
          : { trackingStatus: "UNTRACKED", exitReason: "LEFT" };
        if (hasGuilds) tracked++;
        else untrackedLeft++;
        break;
      }
    }

    if (!update) {
      skipped++;
      continue;
    }
    batch.update(doc.ref, update);
    ops++;
    if (ops >= 400) await flush();
  }
  await flush();

  console.log(`✅ Bereits migriert: ${alreadyMigrated}`);
  console.log(`→ TRACKED: ${tracked}`);
  console.log(`→ UNTRACKED/LEFT: ${untrackedLeft}`);
  console.log(`→ UNTRACKED/KICKED: ${untrackedKicked}`);
  console.log(`⏭ Übersprungen: ${skipped}`);
  if (!execute) console.log("ℹ Dry-Run – nichts geschrieben. Mit --execute erneut starten.");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
