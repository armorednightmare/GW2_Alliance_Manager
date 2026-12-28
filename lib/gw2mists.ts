import { db } from "./firebase-admin";
import { createJobRunId, logJobEvent, withJob } from "./job-log";
import { deriveSeasonStartUtc, fetchLockoutEu } from "./season";

export type Gw2MistsStat =
  | "kills"
  | "wvwRank"
  | "capturedTargets"
  | "capturedCamps"
  | "capturedTowers"
  | "capturedKeeps"
  | "capturedSm"
  | "defendedTargets"
  | "defendedCamps"
  | "defendedTowers"
  | "defendedKeeps"
  | "defendedSm"
  | "escortedDolyaks"
  | "killedDolyaks";

export type Gw2MistsActivityStatus = "ACTIVE" | "INACTIVE" | "NO_DATA";

export interface Gw2MistsActivity {
  status: Gw2MistsActivityStatus;
  kills: number | null;
  matchedStat: Gw2MistsStat | null;
  matchedValue: number | null;
  checkedAt: string;
}

export interface SyncGw2MistsOptions {
  /** Normaler Cron-Lauf: frische NO_DATA-Spieler werden übersprungen. Manueller Admin-Run: alle prüfen. */
  force?: boolean;
  /** Optional: Run-ID des umgebenden Jobs (Cron-Route), sonst wird eine neue erzeugt. */
  runId?: string;
  /** Optional: nächste Season-Grenze (ISO) des umgebenden Cron-Laufs, sonst wird sie aus dem Lockout abgeleitet. */
  seasonStartUtc?: string;
}

interface Gw2MistsRow {
  accountName: string;
  statsAnonymised?: number;
  [stat: string]: any;
}

interface LeaderboardResponse {
  data: Gw2MistsRow[];
  page: number;
  total: number;
}

const SEASON_ENDPOINT = "https://api.gw2mists.com/leaderboard/player/season/v4";
const WEEKLY_ENDPOINT = "https://api.gw2mists.com/leaderboard/player/v4";
const MAX_PER_PAGE = 100;
const EU_REGION = 2;

/** Stats, die auch im regulären (stündlichen) Lauf geprüft werden. */
const TOP_FALLBACK_STATS: Gw2MistsStat[] = ["wvwRank", "capturedTargets", "defendedTargets"];

const FALLBACK_STATS: Gw2MistsStat[] = [
  "wvwRank",
  "capturedTargets",
  "defendedTargets",
  "escortedDolyaks",
  "killedDolyaks",
  "capturedCamps",
  "capturedTowers",
  "capturedKeeps",
  "capturedSm",
  "defendedCamps",
  "defendedTowers",
  "defendedKeeps",
  "defendedSm",
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** So lange bleibt ein NO_DATA-Ergebnis frisch und wird im Cron-Lauf nicht erneut geprüft. */
const NO_DATA_RECHECK_MS = 24 * 60 * 60 * 1000;

/** Zähler für die Baseline-Messung der API-Requests pro Sync-Lauf (wird im Log ausgegeben). */
let leaderboardRequestCount = 0;

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

function parseCheckedAt(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return isNaN(parsed) ? null : parsed;
  }
  const maybeTimestamp = value as { toDate?: () => Date };
  if (typeof maybeTimestamp.toDate === "function") return maybeTimestamp.toDate().getTime();
  return null;
}

/**
 * Existenz bei gw2mists wird aus den vorhandenen Daten abgeleitet (kein separates Feld):
 * status NO_DATA heißt "in keinem Board gefunden". Solche Spieler werden nur
 * sporadisch (alle 24 h bzw. bei manuellem Run) erneut geprüft.
 */
function isFreshNoData(activity: unknown, nowMs: number): boolean {
  const act = activity as Gw2MistsActivity | null | undefined;
  if (!act || act.status !== "NO_DATA") return false;
  const checkedMs = parseCheckedAt(act.checkedAt);
  return checkedMs !== null && nowMs - checkedMs < NO_DATA_RECHECK_MS;
}

async function postLeaderboard(
  endpoint: string,
  stat: Gw2MistsStat,
  search: string,
  page: number,
  perPage: number,
  region = EU_REGION,
  attempt = 1
): Promise<LeaderboardResponse> {
  leaderboardRequestCount++;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": "https://gw2mists.com",
      "Referer": "https://gw2mists.com/",
      "User-Agent": "Mozilla/5.0",
    },
    body: JSON.stringify({
      region,
      filter: {
        stat,
        teams: [],
        search,
        ownAccount: 0,
        periodType: "week",
        weekYear: 0,
        weekCw: 0,
        seasonId: 0,
      },
      sort: 0,
      sortDir: 0,
      page,
      perPage: Math.min(perPage, MAX_PER_PAGE),
    }),
  });

  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await sleep(600 * attempt);
    return postLeaderboard(endpoint, stat, search, page, perPage, region, attempt + 1);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`gw2mists API HTTP ${res.status} (${stat}): ${body.slice(0, 150)}`);
  }

  return (await res.json()) as LeaderboardResponse;
}

async function fetchSinglePlayer(
  endpoint: string,
  stat: Gw2MistsStat,
  accountName: string,
  region = EU_REGION
): Promise<Gw2MistsRow | null> {
  const res = await postLeaderboard(endpoint, stat, accountName, 1, 20, region);
  const lower = accountName.toLowerCase();
  return res.data.find((r) => r.accountName?.toLowerCase() === lower) ?? null;
}

async function loadLeaderboardStatMap(
  endpoint: string,
  stat: Gw2MistsStat,
  region = EU_REGION
): Promise<Map<string, Gw2MistsRow>> {
  const first = await postLeaderboard(endpoint, stat, "", 1, MAX_PER_PAGE, region);
  const totalPages = Math.ceil((first.total || 0) / MAX_PER_PAGE);
  const map = new Map<string, Gw2MistsRow>();

  const collect = (rows: Gw2MistsRow[]) => {
    for (const row of rows) {
      if (row.accountName && row.accountName !== "Anonymized") {
        map.set(row.accountName.toLowerCase(), row);
      }
    }
  };

  collect(first.data);

  const concurrency = 5;
  for (let p = 2; p <= totalPages; p += concurrency) {
    const pages: number[] = [];
    for (let i = 0; i < concurrency && p + i <= totalPages; i++) {
      pages.push(p + i);
    }
    const batch = await Promise.all(
      pages.map((page) => postLeaderboard(endpoint, stat, "", page, MAX_PER_PAGE, region))
    );
    batch.forEach((r) => collect(r.data));
    await sleep(80);
  }

  return map;
}

type FallbackCandidate = { id: string; accountName: string; fullDue?: boolean };

/**
 * Runs incremental fallback checks (> 0) for accounts that had 0 kills.
 * Marks accounts with any stat > 0 as ACTIVE and returns those still inactive.
 */

async function evaluateFallbackStats(
  endpoint: string,
  label: string,
  runId: string,
  candidates: FallbackCandidate[],
  region: number,
  checkedAt: string,
  results: Map<string, Gw2MistsActivity>
): Promise<FallbackCandidate[]> {
  async function runStats(
    stats: Gw2MistsStat[],
    subset: FallbackCandidate[]
  ): Promise<FallbackCandidate[]> {
    let remaining = [...subset];

    for (const stat of stats) {
      if (remaining.length === 0) break;
      const useBulk = remaining.length > 35;
      const current = remaining;

      remaining = await withJob(`cron/gw2mists-${label}-fallback/${stat}`, runId, async () => {
        const bulkMap = useBulk ? await loadLeaderboardStatMap(endpoint, stat, region) : undefined;

        const rows = bulkMap
          ? current.map((m) => bulkMap.get(m.accountName.toLowerCase()) ?? null)
          : await mapWithConcurrency(current, 5, async (m) => {
              await sleep(40);
              return fetchSinglePlayer(endpoint, stat, m.accountName, region);
            });

        const next: FallbackCandidate[] = [];
        for (let idx = 0; idx < current.length; idx++) {
          const m = current[idx];
          const row = rows[idx];
          const val = Number(row?.[stat] ?? 0);
          if (val > 0) {
            results.set(m.id, {
              status: "ACTIVE",
              kills: 0,
              matchedStat: stat,
              matchedValue: val,
              checkedAt,
            });
          } else {
            next.push(m);
          }
        }
        return next;
      }, { candidates: current.length, bulk: useBulk });
    }

    return remaining;
  }

  // Phase 1: Top-Stats für alle Kandidaten (auch im regulären Stundenlauf).
  const afterTop = await runStats(TOP_FALLBACK_STATS, candidates);

  // Phase 2: Restliche Stats nur für Kandidaten mit heute fälligem Vollcheck
  // (erster Lauf des Tages / fälliger NO_DATA-Re-Check / manueller Run).
  const dueRemaining = afterTop.filter((m) => m.fullDue);
  if (dueRemaining.length === 0) return afterTop;

  const afterRest = await runStats(
    FALLBACK_STATS.filter((s) => !TOP_FALLBACK_STATS.includes(s)),
    dueRemaining
  );

  return [...afterTop.filter((m) => !m.fullDue), ...afterRest];
}

/**
 * Evaluates a list of members against a single gw2mists leaderboard endpoint (Season or Weekly).
 * Returns members that were not present on this endpoint at all.
 */
async function evaluateEndpoint(
  endpoint: string,
  label: string,
  runId: string,
  members: FallbackCandidate[],
  region: number,
  checkedAt: string,
  results: Map<string, Gw2MistsActivity>
): Promise<Array<{ id: string; accountName: string }>> {
  if (members.length === 0) return [];

  const useBulk = members.length > 35;

  const zeroKillCandidates: Array<{ id: string; accountName: string }> = [];
  const missing: Array<{ id: string; accountName: string }> = [];

  const rows = await withJob(`cron/gw2mists-${label}-kills`, runId, async () => {
    if (useBulk) {
      const killsMap = await loadLeaderboardStatMap(endpoint, "kills", region);
      return members.map((m) => killsMap.get(m.accountName.toLowerCase()) ?? null);
    }
    return mapWithConcurrency(members, 5, async (m) => {
      await sleep(40);
      return fetchSinglePlayer(endpoint, "kills", m.accountName, region);
    });
  }, { members: members.length, bulk: useBulk });

  for (let idx = 0; idx < members.length; idx++) {
    const m = members[idx];
    const row = rows[idx];

    if (!row) {
      missing.push(m);
      continue;
    }

    const kills = Number(row.kills ?? 0);
    if (kills > 0) {
      results.set(m.id, {
        status: "ACTIVE",
        kills,
        matchedStat: "kills",
        matchedValue: kills,
        checkedAt,
      });
    } else {
      zeroKillCandidates.push(m);
    }
  }

  const stillInactive = await evaluateFallbackStats(
    endpoint,
    label,
    runId,
    zeroKillCandidates,
    region,
    checkedAt,
    results
  );
  for (const m of stillInactive) {
    results.set(m.id, {
      status: "INACTIVE",
      kills: 0,
      matchedStat: null,
      matchedValue: null,
      checkedAt,
    });
  }

  return missing;
}

/**
 * Synchronizes GW2Mists WvW season activity (> 0 threshold) for all ACTIVE members.
 * 1. Check Season endpoint (kills > 0, then incremental fallback stats > 0).
 * 2. For members missing from Season, run the same check on Weekly to catch 0-kill
 *    active players (e.g. wvwRank > 0) and separate INACTIVE vs NO_DATA.
 * 3. Members with a fresh NO_DATA result (checked < 24 h ago, not found on gw2mists)
 *    are skipped in normal cron runs and only re-checked sporadically or on manual runs.
 *    Players found with 0 kills always run through the fallback stats.
 * 4. Fallback stats: regular hourly runs only check the top-3 stats; the full
 *    suite runs once per UTC day per member (first run of the day, due
 *    NO_DATA re-check, first-ever check) and on manual force runs.
 * 5. Full-hour cadence: a run executes at most once per UTC hour bucket
 *    (lastGw2MistsHour in settings/system), so the first scheduler ping at
 *    HH:00 performs the sync regardless of the roster interval. Manual
 *    force runs bypass the bucket gate.
 */
export async function syncGw2MistsActivity(
  region = EU_REGION,
  options: SyncGw2MistsOptions = {}
): Promise<string[]> {
  const logs: string[] = [];
  const startedAt = Date.now();
  leaderboardRequestCount = 0;
  const checkedAt = new Date().toISOString();
  const force = options.force ?? false;
  const runId = options.runId ?? createJobRunId();
  const hourBucket = checkedAt.slice(0, 13); // YYYY-MM-DDTHH (UTC) – HH:00 ist in UTC/CET/CEST derselbe Zeitpunkt

  // Settings immer lesen: Bucket-Gate + bestehende globale Sync-Zeiten
  // (für die virtuellen +0-Punkte im Profil-Diagramm, s. Persist-Schritt).
  const settingsDoc = await db.collection("settings").doc("system").get();
  const settingsData = settingsDoc.exists ? settingsDoc.data() : undefined;
  const existingSyncTimes: string[] = Array.isArray(settingsData?.syncRunTimes)
    ? settingsData.syncRunTimes.filter((t: unknown): t is string => typeof t === "string")
    : [];
  const existingSeasonStarts: string[] = Array.isArray(settingsData?.seasonStarts)
    ? settingsData.seasonStarts.filter((s: unknown): s is string => typeof s === "string")
    : [];

  // Full-hour bucket gate: höchstens ein erfolgreicher Lauf pro UTC-Stunde.
  // Wird erst im Persist-Schritt gesetzt, ein Fehlschlag erlaubt Retry in derselben Stunde.
  if (!force && settingsData?.lastGw2MistsHour === hourBucket) {
    logs.push(`GW2Mists-Lauf für Stunde ${hourBucket} bereits erledigt – übersprungen.`);
    return logs;
  }

  const membersSnap = await db.collection("members").where("trackingStatus", "==", "TRACKED").get();
  const members = membersSnap.docs
    .map((doc) => ({
      id: doc.id,
      accountName: String(doc.data().accountName || "").trim(),
      gw2mistsActivity: (doc.data().gw2mistsActivity ?? null) as Gw2MistsActivity | null,
    }))
    .filter((m) => m.accountName.length > 0);

  if (members.length === 0) {
    logs.push("Keine aktiven Mitglieder gefunden.");
    return logs;
  }

  // Nächste Season-Grenze (für den Seed der Grenzliste, falls noch leer):
  // von der Route übergeben oder aus dem Lockout ableiten.
  let upcomingSeasonStartUtc = options.seasonStartUtc;
  if (!upcomingSeasonStartUtc) {
    try {
      upcomingSeasonStartUtc = deriveSeasonStartUtc(await fetchLockoutEu()).toISOString();
    } catch {
      upcomingSeasonStartUtc = undefined;
    }
  }

  // Vollcheck (alle Fallback-Stats) heute fällig? Kein neues Feld nötig:
  // erster Lauf eines neuen UTC-Tages (Vorher-CheckedAt von gestern),
  // Erstprüfung ohne Bestandsdaten, fälliger NO_DATA-Re-Check oder Force.
  const todayUtc = checkedAt.slice(0, 10);
  const isFullDue = (m: (typeof members)[number]): boolean => {
    if (force) return true;
    const checkedMs = parseCheckedAt(m.gw2mistsActivity?.checkedAt);
    if (checkedMs === null) return true;
    if (new Date(checkedMs).toISOString().slice(0, 10) < todayUtc) return true;
    return m.gw2mistsActivity?.status === "NO_DATA" && startedAt - checkedMs >= NO_DATA_RECHECK_MS;
  };

  const checkedMembers = force
    ? members
    : members.filter((m) => !isFreshNoData(m.gw2mistsActivity, startedAt));
  const toCheck = checkedMembers.map((m) => ({ ...m, fullDue: isFullDue(m) }));
  const skippedNoData = members.length - toCheck.length;
  const fullDueCount = toCheck.filter((m) => m.fullDue).length;

  logs.push(`Prüfe GW2Mists Aktivität für ${toCheck.length} aktive Mitglieder...`);
  logs.push(
    `Fallback-Modus: Vollcheck (13 Stats) heute für ${fullDueCount} Spieler, regulär nur Top-3 für ${toCheck.length - fullDueCount}.`
  );
  if (skippedNoData > 0) {
    logs.push(
      `${skippedNoData} Spieler mit frischem NO_DATA übersprungen (Re-Check alle 24 h; manueller Run prüft alle).`
    );
  }

  const results = new Map<string, Gw2MistsActivity>();
  const missingFromSeason = await evaluateEndpoint(SEASON_ENDPOINT, "season", runId, toCheck, region, checkedAt, results);
  const missingFromWeekly = await evaluateEndpoint(WEEKLY_ENDPOINT, "weekly", runId, missingFromSeason, region, checkedAt, results);

  for (const m of missingFromWeekly) {
    results.set(m.id, {
      status: "NO_DATA",
      kills: null,
      matchedStat: null,
      matchedValue: null,
      checkedAt,
    });
  }

  // Persist in Firestore batches (max 500 ops per batch). Pro Mitglied:
  // Current-Doc-Update + (nur bei Änderung) History-Doc der aktuellen Stunde.
  // Unveränderte Werte erzeugen keinen Punkt – die +0-Sync-Punkte fürs
  // Diagramm werden beim Abruf aus den globalen Sync-Zeiten virtuell
  // generiert (Forward-Fill auf den letzten Änderungspunkt). Aufbewahrung:
  // aktuelle + vorherige Season; ältere Punkte löscht der Rollover in lib/season.
  const entries = Array.from(results.entries());
  const prevById = new Map(members.map((m) => [m.id, m.gw2mistsActivity]));
  const hasChanged = (prev: Gw2MistsActivity | null, activity: Gw2MistsActivity): boolean =>
    !prev ||
    prev.status !== activity.status ||
    prev.kills !== activity.kills ||
    prev.matchedStat !== activity.matchedStat ||
    prev.matchedValue !== activity.matchedValue;

  // Aggregierte Aktivität aller registrierten (ACTIVE) Spieler fürs Dashboard:
  // effektiver Stand je Member = neues Ergebnis dieses Laufs, sonst der
  // vorherige Stand (z. B. übersprungene frische NO_DATA-Spieler).
  let totalKills = 0;
  let killsActivePlayers = 0;
  let knownPlayers = 0;
  let playersPlayed = 0;
  for (const m of members) {
    const eff = results.get(m.id) ?? m.gw2mistsActivity;
    if (!eff) continue;
    knownPlayers++;
    if (eff.status === "ACTIVE") killsActivePlayers++;
    if (typeof eff.kills === "number") totalKills += eff.kills;
    // Tatsächlich gespielt in diesem Intervall: Zuwachs gegenüber dem
    // Vor-Sync (Kills oder, bei Fallback-Aktiven mit 0 Kills, matchedValue).
    // Ohne Vorwert kein Urteil möglich – nicht mitzählen.
    const prev = prevById.get(m.id) ?? null;
    if (prev) {
      if (typeof eff.kills === "number" && typeof prev.kills === "number" && eff.kills > prev.kills) {
        playersPlayed++;
      } else if (
        eff.kills === 0 && prev.kills === 0 &&
        eff.matchedStat && eff.matchedStat === prev.matchedStat &&
        typeof eff.matchedValue === "number" && typeof prev.matchedValue === "number" &&
        eff.matchedValue > prev.matchedValue
      ) {
        playersPlayed++;
      }
    }
  }
  let historyWrites = 0;
  await withJob("cron/gw2mists-persist", runId, async () => {
    // Kanonische Sync-Run-Doc (einmal pro Lauf): Zeit/Zähler als eine Wahrheit,
    // History-Punkte verlinken per syncRef darauf statt Zeiten zu duplizieren.
    // ts am Punkt bleibt als Abfrage-/Ordnungsfeld (Firestore kann nicht über Referenzen ordnen).
    const syncRunRef = db.collection("syncRuns").doc(`${hourBucket}-${runId}`);

    for (let i = 0; i < entries.length; i += 250) {
      const batch = db.batch();
      for (const [memberId, activity] of entries.slice(i, i + 250)) {
        const memberRef = db.collection("members").doc(memberId);
        batch.update(memberRef, { gw2mistsActivity: activity });

        if (hasChanged(prevById.get(memberId) ?? null, activity)) {
          historyWrites++;
          const hourKey = activity.checkedAt.slice(0, 13); // YYYY-MM-DDTHH (UTC)
          batch.set(memberRef.collection("gw2mistsHistory").doc(hourKey), {
            ts: new Date(activity.checkedAt),
            status: activity.status,
            kills: activity.kills,
            matchedStat: activity.matchedStat,
            matchedValue: activity.matchedValue,
            syncRef: syncRunRef,
          });
        }
      }
      await batch.commit();
    }

    await db.collection("settings").doc("system").set(
      {
        lastGw2MistsSync: new Date(),
        lastGw2MistsHour: hourBucket,
        // Globale Sync-Zeiten (FIFO-Cap), um +0-Punkte beim Abruf exakt reproduzieren zu können.
        syncRunTimes: [...existingSyncTimes, checkedAt].slice(-4500),
        // Erste bekannte Season-Grenze seeden (nächster Start aus dem Lockout).
        ...(existingSeasonStarts.length === 0 && upcomingSeasonStartUtc
          ? { seasonStarts: [upcomingSeasonStartUtc] }
          : {}),
      },
      { merge: true }
    );

    await syncRunRef.set({
      ts: new Date(checkedAt),
      hourBucket,
      runId,
      status: "ok",
      membersChecked: entries.length,
      historyWrites,
      // Akkumulierte Aktivität aller registrierten Spieler (Dashboard-Graph, stündlich)
      totalKills,
      killsActivePlayers,
      playersPlayed,
      knownPlayers,
      registeredPlayers: members.length,
    });
  }, { entries: entries.length });
  logs.push(
    `History-Punkte: ${historyWrites} geschrieben (nur Änderungen), ${entries.length - historyWrites} unverändert ausgelassen.`
  );
  logs.push(
    `Aggregiert: ${totalKills.toLocaleString("de-DE")} Season-Kills über ${knownPlayers} bekannte Spieler (im Sync-Run gespeichert).`
  );

  const activeCount = entries.filter(([, a]) => a.status === "ACTIVE").length;
  const inactiveCount = entries.filter(([, a]) => a.status === "INACTIVE").length;
  const noDataCount = entries.filter(([, a]) => a.status === "NO_DATA").length;

  logs.push(
    `GW2Mists Sync fertig: ${activeCount} Aktiv, ${inactiveCount} Inaktiv, ${noDataCount} ohne Daten` +
      (skippedNoData > 0 ? `, ${skippedNoData} NO_DATA übersprungen.` : ".")
  );
  logs.push(
    `GW2Mists API-Requests in diesem Lauf: ${leaderboardRequestCount}, Dauer ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`
  );
  return logs;
}

export interface AccumulatedBackfillResult {
  updated: number;
  created: number;
  skipped: boolean;
  /** Weitere fehlende Abschnitte vorhanden – der nächste Chunk kann automatisch angestoßen werden. */
  hasMoreMissing: boolean;
  logs: string[];
}

/**
 * Stößt den nächsten Backfill-Teilschritt als eigenen HTTP-Request an denselben
 * Endpunkt an (fire-and-forget). Jeder Schritt läuft in seinem eigenen Request
 * unter dem Timeout; die Kette ist durch die endliche Chunk-Anzahl begrenzt und
 * stoppt bei einem Fehler (kein Scheduling im Fehlerpfad). Schlägt das
 * Scheduling fehl (fehlende Env), bleibt der Fortschritt in den fehlenden
 * Totals sichtbar und der nächste manuelle Klick setzt ihn fort.
 */
function scheduleNextBackfillChunk(runId: string, baseUrl?: string): void {
  try {
    const secret = process.env.CRON_SECRET;
    const base = (baseUrl || process.env.NEXTAUTH_URL)?.replace(/\/+$/, "");
    if (!secret || !base) {
      logJobEvent({
        job: "cron/accumulated-backfill",
        runId,
        phase: "error",
        error: "Cannot schedule next chunk: CRON_SECRET/NEXTAUTH_URL missing – click again to continue manually",
      });
      return;
    }
    void fetch(`${base}/api/cron/accumulated-backfill`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    }).catch(() => {
      // Fehler wird beim nächsten manuellen Klick sichtbar (Fortschritt ist persistiert).
    });
  } catch {
    // Scheduling ist Best-Effort; Fortschritt steht in den Docs.
  }
}

const BACKFILL_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * Rechnet fehlende akkumulierte Totals (totalKills etc.) für Sync-Runs der
 * letzten 7 Tage aus den Member-Historienpunkten nach und schreibt sie in die
 * Run-Docs (bzw. erstellt synthetische Run-Docs für Sync-Zeiten aus
 * settings.syncRunTimes UND aus den Zeitstempeln der Member-History-Punkte,
 * für die es noch keine Run-Doc gibt – z. B. aus der Zeit vor der
 * syncRuns-Collection). Traeger-Wert je Member/Zeitpunkt =
 * letzter Change-Punkt <= Sync-Zeitpunkt (Forward-Fill, inkl. Carry-Punkt
 * vor dem Chunk-Start). Nur manuell auslösen (Admin-Button):
 * Verarbeitung in 48h-Teilschritten, damit ein Aufruf sicher unter dem
 * Request-Timeout bleibt. Ohne force werden vollständige Abschnitte per
 * Prescan übersprungen und nur Fehlendes geschrieben (Fortschritt =
 * fehlende Totals selbst); der Button nutzt bypassCooldown statt force.
 * Mit force läuft ein kompletter Durchlauf per Cursor
 * (accumulatedBackfillCursor) inkl. Neuberechnung vorhandener Totals.
 */
export async function backfillAccumulatedActivity(
  opts: { force?: boolean; bypassCooldown?: boolean; runId?: string; baseUrl?: string } = {}
): Promise<AccumulatedBackfillResult> {
  const runId = opts.runId ?? createJobRunId();
  const force = opts.force ?? false;

  const result = await withJob("cron/accumulated-backfill", runId, async (): Promise<AccumulatedBackfillResult> => {
    const logs: string[] = [];
    const now = Date.now();
    const windowStart = now - 7 * 24 * 60 * 60 * 1000;

    const settingsSnap = await db.collection("settings").doc("system").get();
    const settingsData = settingsSnap.exists ? settingsSnap.data() : undefined;
    const lastAttemptMs = parseCheckedAt(settingsData?.lastAccumulatedBackfillAt);
    if (!force && !opts.bypassCooldown && lastAttemptMs !== null && now - lastAttemptMs < BACKFILL_COOLDOWN_MS) {
      logs.push("Accumulated-Backfill übersprungen (Cooldown 1h seit letztem Versuch).");
      return { updated: 0, created: 0, skipped: true, hasMoreMissing: false, logs };
    }
    await db.collection("settings").doc("system").set({ lastAccumulatedBackfillAt: new Date() }, { merge: true });

    // Schrittweiser Fortschritt (Timeout-sicher): 48h-Chunks über das 7-Tage-
    // Fenster. Ohne force wird der erste unvollständige Chunk gesucht
    // (vollständige Chunks werden in derselben Anfrage übersprungen, nur
    // Fehlendes wird geschrieben); mit force sequenziell per Cursor.
    const CHUNK_MS = 48 * 60 * 60 * 1000;
    const cursorMs = parseCheckedAt(settingsData?.accumulatedBackfillCursor);
    let chunkStart =
      cursorMs !== null && cursorMs > windowStart && cursorMs < now ? cursorMs : windowStart;
    let chunkEnd = Math.min(chunkStart + CHUNK_MS, now);
    let isFinalChunk = chunkEnd >= now;
    const persistCursor = async () => {
      if (force) {
        await db
          .collection("settings")
          .doc("system")
          .set({ accumulatedBackfillCursor: isFinalChunk ? null : new Date(chunkEnd) }, { merge: true });
      } else if (settingsData?.accumulatedBackfillCursor !== undefined) {
        // Fortschritt ergibt sich aus den fehlenden Totals selbst – Cursor obsolet.
        await db.collection("settings").doc("system").set({ accumulatedBackfillCursor: null }, { merge: true });
      }
    };

    const syncRunTimes: string[] = Array.isArray(settingsData?.syncRunTimes)
      ? settingsData.syncRunTimes.filter((t: unknown): t is string => typeof t === "string")
      : [];

    // Bestehende Runs im Gesamtfenster (für Updates + ihre Zeitstempel + Prescan)
    const runsSnap = await db.collection("syncRuns").where("ts", ">=", new Date(windowStart)).orderBy("ts", "asc").get();
    const runsByTs = new Map<number, { ref: FirebaseFirestore.DocumentReference; hasTotals: boolean }>();
    for (const doc of runsSnap.docs) {
      const t = parseCheckedAt(doc.data().ts);
      // Vollständig = Totals UND playersPlayed vorhanden (Alt-Runs ohne
      // playersPlayed gelten als fehlend und werden vom Button nachgefüllt).
      if (t !== null) runsByTs.set(t, {
        ref: doc.ref,
        hasTotals: typeof doc.data().totalKills === "number" && typeof doc.data().playersPlayed === "number",
      });
    }

    // History-Zeitstempel als zusätzliche Sync-Zeiten-Quelle: Punkte aus der
    // Zeit vor syncRuns/syncRunTimes tragen ihre checkedAt als ts – daraus
    // lassen sich auch jene Stunden synthetisch nachrechnen. Die geladenen
    // Punkte werden unten für den Ziel-Chunk wiederverwendet (kein Doppel-Read).
    type HistPoint = { t: number; kills: number | null; status: string };
    const historyPointsByMember = new Map<string, HistPoint[]>();
    const historyTimesSet = new Set<number>();
    const allWindowPointsSnap = await db
      .collectionGroup("gw2mistsHistory")
      .where("ts", ">=", new Date(windowStart))
      .orderBy("ts", "asc")
      .select("ts", "kills", "status")
      .get();
    for (const doc of allWindowPointsSnap.docs) {
      const memberId = doc.ref.parent.parent?.id;
      const t = parseCheckedAt(doc.data().ts);
      if (memberId && t !== null) {
        const arr = historyPointsByMember.get(memberId) ?? [];
        arr.push({ t, kills: (doc.data().kills ?? null) as number | null, status: String(doc.data().status || "") });
        historyPointsByMember.set(memberId, arr);
        historyTimesSet.add(t);
      }
    }

    const allSyncTimes = [...new Set([
      ...[...runsByTs.keys()],
      ...syncRunTimes.map((t) => parseCheckedAt(t)).filter((t): t is number => t !== null && t >= windowStart && t <= now),
      ...[...historyTimesSet].filter((t) => t <= now),
    ])].sort((a, b) => a - b);

    let hasMoreMissing = false;
    if (!force) {
      // Unvollständige 48h-Abschnitte sammeln – vollständige werden in dieser
      // Anfrage übersprungen, ohne Member-Punkte zu laden. Verarbeitet wird
      // nur der erste unvollständige; ob danach noch weitere fehlen, steuert
      // die Selbst-Fortsetzung (scheduleNextBackfillChunk).
      const incompleteStarts: number[] = [];
      for (let cs = windowStart; cs < now; cs += CHUNK_MS) {
        const ce = Math.min(cs + CHUNK_MS, now);
        const inChunk = allSyncTimes.filter((t) => t >= cs && (ce >= now ? t <= ce : t < ce));
        const incomplete = inChunk.some((t) => {
          const run = runsByTs.get(t);
          return !run || !run.hasTotals;
        });
        if (incomplete) incompleteStarts.push(cs);
      }
      if (incompleteStarts.length === 0) {
        await persistCursor();
        logs.push("Alle Sync-Runs im Fenster haben bereits Totals – Backfill abgeschlossen.");
        return { updated: 0, created: 0, skipped: false, hasMoreMissing: false, logs };
      }
      chunkStart = incompleteStarts[0];
      chunkEnd = Math.min(chunkStart + CHUNK_MS, now);
      isFinalChunk = chunkEnd >= now;
      hasMoreMissing = incompleteStarts.length > 1;
      logs.push(
        `Backfill-Teilschritt (fehlend): ${new Date(chunkStart).toISOString()} bis ${new Date(chunkEnd).toISOString()}.`
      );
    } else {
      hasMoreMissing = !isFinalChunk;
      logs.push(
        `Backfill-Teilschritt (Force): ${new Date(chunkStart).toISOString()} bis ${new Date(chunkEnd).toISOString()}${cursorMs !== null && cursorMs > windowStart ? " (Cursor fortgesetzt)" : ""}.`
      );
    }

    const syncTimes = allSyncTimes.filter((t) => t >= chunkStart && t <= chunkEnd);

    if (syncTimes.length === 0) {
      await persistCursor();
      logs.push(
        isFinalChunk
          ? "Keine Sync-Zeiten in diesem Teilschritt – Backfill abgeschlossen."
          : "Keine Sync-Zeiten in diesem Teilschritt – nächster Abschnitt wird automatisch angestoßen."
      );
      return { updated: 0, created: 0, skipped: false, hasMoreMissing: hasMoreMissing || (force && !isFinalChunk), logs };
    }

    const needsWork = force || syncTimes.some((t) => {
      const run = runsByTs.get(t);
      return !run || !run.hasTotals;
    });
    if (!needsWork) {
      await persistCursor();
      logs.push(
        isFinalChunk
          ? "Alle Sync-Runs im Fenster haben bereits Totals – Backfill abgeschlossen."
          : "In diesem Teilschritt bereits alle Totals vorhanden – nächster Abschnitt wird automatisch angestoßen."
      );
      return { updated: 0, created: 0, skipped: false, hasMoreMissing, logs };
    }

    // Aktive Member (Population + Carry-Abfrage) und Fenster-Punkte aller Member
    const membersSnap = await db.collection("members").where("trackingStatus", "==", "TRACKED").select("gw2mistsActivity").get();
    const memberIds = membersSnap.docs.map((d) => d.id);
    const registeredPlayers = memberIds.length;

    const pointsByMember = new Map<string, HistPoint[]>();
    const addPoint = (memberId: string, point: HistPoint) => {
      const arr = pointsByMember.get(memberId) ?? [];
      arr.push(point);
      pointsByMember.set(memberId, arr);
    };

    // Fenster-Punkte des Ziel-Chunks aus dem Prescan laden (kein zweiter Read)
    for (const [memberId, points] of historyPointsByMember) {
      const inChunk = points.filter((p) => p.t >= chunkStart && p.t <= chunkEnd);
      if (inChunk.length > 0) pointsByMember.set(memberId, [...inChunk]);
    }

    // Carry-Punkt je Member (letzter Punkt vor dem Fenster)
    for (let i = 0; i < memberIds.length; i += 20) {
      await Promise.all(
        memberIds.slice(i, i + 20).map(async (memberId) => {
          const carrySnap = await db
            .collection("members")
            .doc(memberId)
            .collection("gw2mistsHistory")
            .where("ts", "<", new Date(chunkStart))
            .orderBy("ts", "desc")
            .limit(1)
            .select("ts", "kills", "status")
            .get();
          if (!carrySnap.empty) {
            const data = carrySnap.docs[0].data();
            const t = parseCheckedAt(data.ts);
            if (t !== null) addPoint(memberId, { t, kills: (data.kills ?? null) as number | null, status: String(data.status || "") });
          }
        })
      );
    }

    for (const arr of pointsByMember.values()) arr.sort((a, b) => a.t - b.t);
    const memberStates = [...pointsByMember.entries()].map(([memberId, points]) => ({ memberId, points, idx: -1 }));

    let updated = 0;
    let created = 0;
    // Firestore-Batches sind single-use – bei 400 Ops frisch ersetzen.
    let currentBatch = db.batch();
    let ops = 0;
    const flush = async () => {
      if (ops === 0) return;
      await currentBatch.commit();
      currentBatch = db.batch();
      ops = 0;
    };

    for (const t of syncTimes) {
      let totalKills = 0;
      let killsActivePlayers = 0;
      let knownPlayers = 0;
      let playersPlayed = 0;
      for (const state of memberStates) {
        while (state.idx + 1 < state.points.length && state.points[state.idx + 1].t <= t) state.idx++;
        if (state.idx < 0) continue;
        const point = state.points[state.idx];
        knownPlayers++;
        if (point.status === "ACTIVE") killsActivePlayers++;
        if (typeof point.kills === "number") totalKills += point.kills;
        // Gespielt in diesem Intervall: Change-Punkt genau zu t mit Zuwachs ggü. Vorpunkt
        if (
          point.t === t && state.idx > 0 &&
          typeof point.kills === "number" && typeof state.points[state.idx - 1].kills === "number" &&
          point.kills > (state.points[state.idx - 1].kills as number)
        ) {
          playersPlayed++;
        }
      }

      const existingRun = runsByTs.get(t);
      const totals = { totalKills, killsActivePlayers, playersPlayed, knownPlayers, registeredPlayers };
      if (existingRun) {
        if (!force && existingRun.hasTotals) continue;
        currentBatch.update(existingRun.ref, totals);
        updated++;
      } else {
        const hourBucket = new Date(t).toISOString().slice(0, 13);
        currentBatch.set(db.collection("syncRuns").doc(`backfill-${t}`), {
          ts: new Date(t),
          hourBucket,
          runId: "backfill",
          status: "backfilled",
          membersChecked: knownPlayers,
          historyWrites: 0,
          ...totals,
        });
        created++;
      }
      ops++;
      if (ops >= 400) await flush();
    }
    await flush();
    await persistCursor();

    logs.push(
      `Accumulated-Backfill${isFinalChunk ? " abgeschlossen" : " (Teilschritt)"}: ${updated} Runs aktualisiert, ${created} synthetische Runs erstellt.` +
        (isFinalChunk ? "" : " Nächster Abschnitt wird automatisch angestoßen.")
    );
    return { updated, created, skipped: false, hasMoreMissing, logs };
  });

  if (result.hasMoreMissing) {
    scheduleNextBackfillChunk(runId, opts.baseUrl);
  }
  return result;
}
