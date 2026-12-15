import { db } from "./firebase-admin";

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

async function postLeaderboard(
  endpoint: string,
  stat: Gw2MistsStat,
  search: string,
  page: number,
  perPage: number,
  region = EU_REGION,
  attempt = 1
): Promise<LeaderboardResponse> {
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

/**
 * Runs incremental fallback checks (> 0) for accounts that had 0 kills.
 * Marks accounts with any stat > 0 as ACTIVE and returns those still inactive.
 */
async function evaluateFallbackStats(
  endpoint: string,
  candidates: Array<{ id: string; accountName: string }>,
  region: number,
  checkedAt: string,
  results: Map<string, Gw2MistsActivity>
): Promise<Array<{ id: string; accountName: string }>> {
  let remaining = [...candidates];

  for (const stat of FALLBACK_STATS) {
    if (remaining.length === 0) break;
    const useBulk = remaining.length > 35;
    const bulkMap = useBulk ? await loadLeaderboardStatMap(endpoint, stat, region) : undefined;
    const next: Array<{ id: string; accountName: string }> = [];

    for (const m of remaining) {
      const row = bulkMap
        ? bulkMap.get(m.accountName.toLowerCase()) ?? null
        : (await sleep(40), await fetchSinglePlayer(endpoint, stat, m.accountName, region));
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
    remaining = next;
  }

  return remaining;
}

/**
 * Evaluates a list of members against a single gw2mists leaderboard endpoint (Season or Weekly).
 * Returns members that were not present on this endpoint at all.
 */
async function evaluateEndpoint(
  endpoint: string,
  members: Array<{ id: string; accountName: string }>,
  region: number,
  checkedAt: string,
  results: Map<string, Gw2MistsActivity>
): Promise<Array<{ id: string; accountName: string }>> {
  if (members.length === 0) return [];

  const useBulk = members.length > 35;
  const killsMap = useBulk
    ? await loadLeaderboardStatMap(endpoint, "kills", region)
    : undefined;

  const zeroKillCandidates: Array<{ id: string; accountName: string }> = [];
  const missing: Array<{ id: string; accountName: string }> = [];

  for (const m of members) {
    const row = killsMap
      ? killsMap.get(m.accountName.toLowerCase()) ?? null
      : (await sleep(40), await fetchSinglePlayer(endpoint, "kills", m.accountName, region));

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
 */
export async function syncGw2MistsActivity(region = EU_REGION): Promise<string[]> {
  const logs: string[] = [];
  const checkedAt = new Date().toISOString();

  const membersSnap = await db.collection("members").where("status", "==", "ACTIVE").get();
  const members = membersSnap.docs
    .map((doc) => ({ id: doc.id, accountName: String(doc.data().accountName || "").trim() }))
    .filter((m) => m.accountName.length > 0);

  if (members.length === 0) {
    logs.push("Keine aktiven Mitglieder gefunden.");
    return logs;
  }

  logs.push(`Prüfe GW2Mists Aktivität für ${members.length} aktive Mitglieder...`);

  const results = new Map<string, Gw2MistsActivity>();
  const missingFromSeason = await evaluateEndpoint(SEASON_ENDPOINT, members, region, checkedAt, results);
  const missingFromWeekly = await evaluateEndpoint(WEEKLY_ENDPOINT, missingFromSeason, region, checkedAt, results);

  for (const m of missingFromWeekly) {
    results.set(m.id, {
      status: "NO_DATA",
      kills: null,
      matchedStat: null,
      matchedValue: null,
      checkedAt,
    });
  }

  // Persist in Firestore batches (max 500 ops per batch)
  const entries = Array.from(results.entries());
  for (let i = 0; i < entries.length; i += 450) {
    const batch = db.batch();
    for (const [memberId, activity] of entries.slice(i, i + 450)) {
      batch.update(db.collection("members").doc(memberId), { gw2mistsActivity: activity });
    }
    await batch.commit();
  }

  await db.collection("settings").doc("system").set(
    { lastGw2MistsSync: new Date() },
    { merge: true }
  );

  const activeCount = entries.filter(([, a]) => a.status === "ACTIVE").length;
  const inactiveCount = entries.filter(([, a]) => a.status === "INACTIVE").length;
  const noDataCount = entries.filter(([, a]) => a.status === "NO_DATA").length;

  logs.push(
    `GW2Mists Sync fertig: ${activeCount} Aktiv, ${inactiveCount} Inaktiv, ${noDataCount} ohne Daten.`
  );
  return logs;
}
