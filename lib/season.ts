import { db } from "./firebase-admin";
import type { Gw2MistsActivity } from "./gw2mists";

const LOCKOUT_URL = "https://api.guildwars2.com/v2/wvw/timers/lockout";

/** Snapshot-Fenster vor dem Season-Start (Freitag 18:00 UTC). */
const WINDOW_MS = 2 * 60 * 60 * 1000;
/** Manueller Snapshot ist frühestens so weit vor dem Season-Start erlaubt. */
const MANUAL_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface SeasonRolloverResult {
  rolled: boolean;
  reason: string;
  seasonKey?: string;
  seasonStartUtc?: string;
  lockoutEu?: string;
  copied: number;
  logs: string[];
}

/**
 * Der Lockout-Zeitstempel ist die Deadline für den Spieler-Teamwechsel
 * (WvW-Gilde markieren). Danach läuft das Team-Assignment bis zum
 * Freitag-Server-Reset, mit dem die neue Season beginnt (18:00 UTC =
 * 19:00 CET / 20:00 CEST). Season-Start ist daher der erste Freitag
 * 18:00 UTC *nach* dem Lockout.
 */
export function deriveSeasonStartUtc(lockout: Date): Date {
  const start = new Date(
    Date.UTC(lockout.getUTCFullYear(), lockout.getUTCMonth(), lockout.getUTCDate(), 18, 0, 0, 0)
  );
  // Friday = 5 (JS UTC weekday). Advance until a Friday 18:00 UTC strictly after the lockout.
  while (start.getUTCDay() !== 5 || start.getTime() <= lockout.getTime()) {
    start.setUTCDate(start.getUTCDate() + 1);
  }
  return start;
}

export async function fetchLockoutEu(): Promise<Date> {
  const res = await fetch(LOCKOUT_URL, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`GW2 lockout API HTTP ${res.status}`);
  }
  const data = (await res.json()) as { eu?: string };
  const lockout = new Date(data.eu || "");
  if (isNaN(lockout.getTime())) {
    throw new Error(`GW2 lockout API lieferte kein gültiges EU-Datum: ${JSON.stringify(data)}`);
  }
  return lockout;
}

/**
 * Kopiert die aktuelle GW2Mists-Activity aller Member als Vor-Season-Backup
 * (`prevSeasonActivity` + `prevSeasonKey`), wenn der Season-Start unmittelbar
 * bevorsteht. Idempotent pro Season-Key: bereits kopierte Member werden übersprungen.
 * Der Lockout wird bei jedem Aufruf live abgefragt (kleine Abfrage, keine Speicherung nötig);
 * einzig die kopierten Member-Dokumente selbst dienen als Dauer-Guard.
 */
export async function checkSeasonRollover(
  opts: { manual?: boolean; now?: Date } = {}
): Promise<SeasonRolloverResult> {
  const logs: string[] = [];
  const now = opts.now ?? new Date();
  const lockout = await fetchLockoutEu();
  const seasonStart = deriveSeasonStartUtc(lockout);
  const seasonKey = seasonStart.toISOString().slice(0, 10);
  const lockoutEu = lockout.toISOString();
  const seasonStartUtc = seasonStart.toISOString();

  const inWindow = now.getTime() >= seasonStart.getTime() - WINDOW_MS && now.getTime() < seasonStart.getTime();
  const manualAllowed =
    !!opts.manual &&
    now.getTime() < seasonStart.getTime() &&
    seasonStart.getTime() - now.getTime() <= MANUAL_WINDOW_MS;

  logs.push(
    `Season-Check: Lockout EU ${lockoutEu}, nächster Season-Start ${seasonStartUtc} (Key ${seasonKey}).`
  );

  if (!inWindow && !manualAllowed) {
    logs.push(
      opts.manual
        ? "Kein manueller Snapshot: nur innerhalb von 24 h vor dem Season-Start (Freitag 18:00 UTC) möglich."
        : "Kein Snapshot nötig (außerhalb des Fensters vor dem Season-Start)."
    );
    return { rolled: false, reason: "outside-window", seasonKey, seasonStartUtc, lockoutEu, copied: 0, logs };
  }

  const membersSnap = await db.collection("members").get();
  const pending = membersSnap.docs.filter((doc) => {
    const data = doc.data();
    return !!data.gw2mistsActivity && data.prevSeasonKey !== seasonKey;
  });

  let copied = 0;
  if (pending.length === 0) {
    logs.push(`Vor-Season ${seasonKey} bereits gespeichert – nichts zu kopieren.`);
  } else {
    for (let i = 0; i < pending.length; i += 450) {
      const batch = db.batch();
      for (const doc of pending.slice(i, i + 450)) {
        const activity = doc.data().gw2mistsActivity as Gw2MistsActivity;
        batch.update(doc.ref, { prevSeasonActivity: activity, prevSeasonKey: seasonKey });
        copied++;
      }
      await batch.commit();
    }
    logs.push(
      `Vor-Season gespeichert (${seasonKey}): ${copied} Member kopiert${opts.manual ? " (manuell)" : ""}.`
    );
  }

  // Retention der Change-Point-Historie: Nur aktuelle + vorherige Season
  // behalten. Die vorherige Season ist der zuletzt gesetzte currentSeasonKey;
  // alles mit kleinerem seasonKey wird einmalig beim Rollover gelöscht.
  const settingsSnap = await db.collection("settings").doc("system").get();
  const previousSeasonKey = settingsSnap.exists ? (settingsSnap.data()?.currentSeasonKey as string | undefined) : undefined;
  if (previousSeasonKey && previousSeasonKey !== seasonKey) {
    let deleted = 0;
    for (let guard = 0; guard < 200; guard++) {
      const oldSnap = await db
        .collectionGroup("gw2mistsHistory")
        .where("seasonKey", "<", previousSeasonKey)
        .limit(500)
        .get();
      if (oldSnap.empty) break;
      const batch = db.batch();
      oldSnap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
      deleted += oldSnap.size;
      if (oldSnap.size < 500) break;
    }
    if (deleted > 0) {
      logs.push(`Alte History-Punkte (seasonKey < ${previousSeasonKey}) gelöscht: ${deleted}.`);
    }
  }
  if ((settingsSnap.exists ? settingsSnap.data()?.currentSeasonKey : undefined) !== seasonKey) {
    await db.collection("settings").doc("system").set({ currentSeasonKey: seasonKey }, { merge: true });
  }

  return {
    rolled: copied > 0,
    reason: copied > 0 ? "snapshotted" : "already-snapshotted",
    seasonKey,
    seasonStartUtc,
    lockoutEu,
    copied,
    logs,
  };
}
