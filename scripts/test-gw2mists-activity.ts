import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as fs from "fs";

type Gw2MistsStat =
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

interface Gw2MistsRow {
  accountName: string;
  teamId?: number;
  teamName?: string;
  guildName?: string | null;
  guildTag?: string | null;
  selectedGuildName?: string | null;
  selectedGuildTag?: string | null;
  statsAnonymised?: number;
  [stat: string]: any;
}

interface LeaderboardResponse {
  data: Gw2MistsRow[];
  page: number;
  total: number;
}

interface MemberRecord {
  id: string;
  accountName: string;
  guilds: Array<{ id: string; name?: string; tag?: string }>;
}

interface ActivityResult {
  accountName: string;
  guildTags: string;
  status: "ACTIVE_BY_KILLS" | "ACTIVE_BY_FALLBACK" | "LOW_ACTIVITY" | "NO_SEASON_DATA";
  kills: number | null;
  maxKills: number | null;
  matchedStat?: string;
  matchedValue?: number;
  checkedStats: Record<string, number>;
  weeklyExists?: boolean;
  gw2mistsGuildTag?: string | null;
  gw2mistsTeam?: string | null;
}

const SEASON_ENDPOINT = "https://api.gw2mists.com/leaderboard/player/season/v4";
const WEEKLY_ENDPOINT = "https://api.gw2mists.com/leaderboard/player/v4";
const MAX_PER_PAGE = 100;

/**
 * Inkrementelle Fallback-Stats, die NUR dann abgefragt werden,
 * wenn ein Spieler zwar im Season-Leaderboard steht, aber unter minKills liegt.
 */
const FALLBACK_CHECKS: Array<{ stat: Gw2MistsStat; min: number; label: string }> = [
  { stat: "wvwRank", min: 1, label: "WvW Ranks" },
  { stat: "capturedTargets", min: 1, label: "Captured Targets" },
  { stat: "defendedTargets", min: 1, label: "Defended Targets" },
  { stat: "escortedDolyaks", min: 1, label: "Escorted Dolyaks" },
  { stat: "killedDolyaks", min: 1, label: "Killed Dolyaks" },
  { stat: "capturedCamps", min: 1, label: "Captured Camps" },
  { stat: "capturedTowers", min: 1, label: "Captured Towers" },
  { stat: "capturedKeeps", min: 1, label: "Captured Keeps" },
  { stat: "capturedSm", min: 1, label: "Captured SMC" },
  { stat: "defendedCamps", min: 1, label: "Defended Camps" },
  { stat: "defendedTowers", min: 1, label: "Defended Towers" },
  { stat: "defendedKeeps", min: 1, label: "Defended Keeps" },
  { stat: "defendedSm", min: 1, label: "Defended SMC" },
];

function parseArgs() {
  const args = process.argv.slice(2);
  const getVal = (prefix: string) => {
    const found = args.find((a) => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : undefined;
  };

  return {
    region: Number(getVal("--region=") ?? 2), // 2 = EU, 1 = NA
    minKills: Number(getVal("--min-kills=") ?? 1),
    limit: getVal("--limit=") ? Number(getVal("--limit=")) : undefined,
    guildFilter: getVal("--guild=")?.toLowerCase(),
    checkWeekly: args.includes("--check-weekly"),
    csvPath: getVal("--csv="),
    projectId: getVal("--project=") ?? process.env.FIREBASE_PROJECT_ID ?? "gw2-alliance-manager",
  };
}

async function initFirestoreReadOnly(projectId: string) {
  try {
    await import("dotenv/config");
  } catch {
    // Optional in Cloud Shell / Firebase Console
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
      // Cloud Shell / Firebase Console nutzt Application Default Credentials
      initializeApp({ projectId });
    }
  }

  return getFirestore();
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function postLeaderboard(
  endpoint: string,
  params: {
    region: number;
    stat: Gw2MistsStat;
    search: string;
    page: number;
    perPage: number;
  },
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
      region: params.region,
      filter: {
        stat: params.stat,
        teams: [],
        search: params.search,
        ownAccount: 0,
        periodType: "week",
        weekYear: 0,
        weekCw: 0,
        seasonId: 0,
      },
      sort: 0,
      sortDir: 0,
      page: params.page,
      perPage: Math.min(params.perPage, MAX_PER_PAGE),
    }),
  });

  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await sleep(600 * attempt);
    return postLeaderboard(endpoint, params, attempt + 1);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`gw2mists HTTP ${res.status} (${params.stat}): ${body.slice(0, 200)}`);
  }

  return (await res.json()) as LeaderboardResponse;
}

async function fetchSinglePlayerStat(
  endpoint: string,
  region: number,
  stat: Gw2MistsStat,
  accountName: string
): Promise<Gw2MistsRow | null> {
  const res = await postLeaderboard(endpoint, {
    region,
    stat,
    search: accountName,
    page: 1,
    perPage: 20,
  });

  const lower = accountName.toLowerCase();
  return res.data.find((row) => row.accountName?.toLowerCase() === lower) ?? null;
}

async function loadFullLeaderboardStatMap(
  endpoint: string,
  region: number,
  stat: Gw2MistsStat
): Promise<Map<string, Gw2MistsRow>> {
  const first = await postLeaderboard(endpoint, {
    region,
    stat,
    search: "",
    page: 1,
    perPage: MAX_PER_PAGE,
  });

  const totalPages = Math.ceil((first.total || 0) / MAX_PER_PAGE);
  const map = new Map<string, Gw2MistsRow>();

  const addRows = (rows: Gw2MistsRow[]) => {
    for (const row of rows) {
      if (row.accountName && row.accountName !== "Anonymized") {
        map.set(row.accountName.toLowerCase(), row);
      }
    }
  };

  addRows(first.data);
  console.log(`   ↳ Lade ${stat}: Seite 1/${totalPages} (${first.total} Einträge)...`);

  const concurrency = 4;
  for (let p = 2; p <= totalPages; p += concurrency) {
    const batchPages: number[] = [];
    for (let i = 0; i < concurrency && p + i <= totalPages; i++) {
      batchPages.push(p + i);
    }

    const responses = await Promise.all(
      batchPages.map((page) =>
        postLeaderboard(endpoint, {
          region,
          stat,
          search: "",
          page,
          perPage: MAX_PER_PAGE,
        })
      )
    );

    responses.forEach((r) => addRows(r.data));
    await sleep(100);
  }

  return map;
}

async function main() {
  const opts = parseArgs();
  console.log("🔍 gw2mists Season-Aktivitätstest (READ-ONLY auf Firestore)");
  console.log(
    `⚙️  Region=${opts.region === 2 ? "EU" : "NA"}, minKills=${opts.minKills}, checkWeekly=${opts.checkWeekly}${
      opts.limit ? `, limit=${opts.limit}` : ""
    }${opts.guildFilter ? `, guild=${opts.guildFilter}` : ""}`
  );

  // 1. Aktive Allianz-Mitglieder aus Firestore laden (ausschließlich .get(), KEINE Writes!)
  const db = await initFirestoreReadOnly(opts.projectId);
  const snap = await db
    .collection("members")
    .where("trackingStatus", "==", "TRACKED")
    .where("isAllianceMember", "==", true)
    .get();

  let members: MemberRecord[] = snap.docs
    .map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        accountName: String(data.accountName || "").trim(),
        guilds: Array.isArray(data.guilds) ? data.guilds : [],
      };
    })
    .filter((m) => m.accountName.length > 0);

  if (opts.guildFilter) {
    members = members.filter((m) =>
      m.guilds.some(
        (g) =>
          g.tag?.toLowerCase().includes(opts.guildFilter!) ||
          g.name?.toLowerCase().includes(opts.guildFilter!)
      )
    );
  }

  if (opts.limit && opts.limit > 0) {
    members = members.slice(0, opts.limit);
  }

  console.log(`👥 Zu prüfende aktive Allianz-Mitglieder: ${members.length}`);
  if (members.length === 0) return;

  // 2. Stufe 1: Season Kills prüfen
  const results = new Map<string, ActivityResult>();
  const lowKillMembers: MemberRecord[] = [];
  const missingSeasonMembers: MemberRecord[] = [];

  const getKillsRow = async (
    accountName: string,
    bulkMap?: Map<string, Gw2MistsRow>
  ): Promise<Gw2MistsRow | null> => {
    if (bulkMap) return bulkMap.get(accountName.toLowerCase()) ?? null;
    await sleep(40);
    return fetchSinglePlayerStat(SEASON_ENDPOINT, opts.region, "kills", accountName);
  };

  let killsBulkMap: Map<string, Gw2MistsRow> | undefined;
  if (members.length > 35) {
    console.log("📡 Stufe 1: Lade EU/NA Season-Kills-Leaderboard einmalig im Batch...");
    killsBulkMap = await loadFullLeaderboardStatMap(SEASON_ENDPOINT, opts.region, "kills");
  } else {
    console.log("📡 Stufe 1: Frage Season-Kills einzeln ab...");
  }

  for (const m of members) {
    const guildTags = m.guilds.map((g) => g.tag || g.name || g.id).join(", ");
    const row = await getKillsRow(m.accountName, killsBulkMap);

    if (!row) {
      missingSeasonMembers.push(m);
      results.set(m.accountName, {
        accountName: m.accountName,
        guildTags,
        status: "NO_SEASON_DATA",
        kills: null,
        maxKills: null,
        checkedStats: {},
      });
      continue;
    }

    const kills = Number(row.kills ?? 0);
    const maxKills = row.maxKills != null ? Number(row.maxKills) : null;
    const base: ActivityResult = {
      accountName: m.accountName,
      guildTags,
      status: kills >= opts.minKills ? "ACTIVE_BY_KILLS" : "LOW_ACTIVITY",
      kills,
      maxKills,
      checkedStats: { kills },
      gw2mistsGuildTag: row.guildTag ?? row.selectedGuildTag ?? null,
      gw2mistsTeam: row.teamName ?? null,
    };

    if (kills >= opts.minKills) {
      base.matchedStat = "kills";
      base.matchedValue = kills;
      results.set(m.accountName, base);
    } else {
      results.set(m.accountName, base);
      lowKillMembers.push(m);
    }
  }

  // 3. Stufe 2..N: Inkrementelle Fallback-Checks NUR für Spieler mit 1 <= kills < minKills
  let remaining = [...lowKillMembers];
  for (const check of FALLBACK_CHECKS) {
    if (remaining.length === 0) break;

    console.log(
      `🔎 Fallback-Check '${check.stat}' (>= ${check.min}) für ${remaining.length} Spieler mit < ${opts.minKills} Kills...`
    );

    const useBulk = remaining.length > 35;
    const bulkMap = useBulk
      ? await loadFullLeaderboardStatMap(SEASON_ENDPOINT, opts.region, check.stat)
      : undefined;

    const nextRemaining: MemberRecord[] = [];
    for (const m of remaining) {
      const row = bulkMap
        ? bulkMap.get(m.accountName.toLowerCase()) ?? null
        : (await sleep(40), await fetchSinglePlayerStat(SEASON_ENDPOINT, opts.region, check.stat, m.accountName));

      const val = Number(row?.[check.stat] ?? 0);
      const entry = results.get(m.accountName)!;
      entry.checkedStats[check.stat] = val;

      if (val >= check.min) {
        entry.status = "ACTIVE_BY_FALLBACK";
        entry.matchedStat = check.stat;
        entry.matchedValue = val;
      } else {
        nextRemaining.push(m);
      }
    }

    remaining = nextRemaining;
  }

  // 4. Optional: Bei Spielern ohne Season-Daten im Weekly-Endpoint prüfen, ob gw2mists-Account existiert
  if (opts.checkWeekly && missingSeasonMembers.length > 0) {
    console.log(
      `🗓️  Prüfe Weekly-Endpoint für ${missingSeasonMembers.length} Spieler ohne Season-Eintrag...`
    );
    const useBulk = missingSeasonMembers.length > 35;
    const weeklyMap = useBulk
      ? await loadFullLeaderboardStatMap(WEEKLY_ENDPOINT, opts.region, "kills")
      : undefined;

    for (const m of missingSeasonMembers) {
      const row = weeklyMap
        ? weeklyMap.get(m.accountName.toLowerCase()) ?? null
        : (await sleep(40), await fetchSinglePlayerStat(WEEKLY_ENDPOINT, opts.region, "kills", m.accountName));

      const entry = results.get(m.accountName)!;
      entry.weeklyExists = Boolean(row);
      if (row) {
        entry.gw2mistsGuildTag = row.guildTag ?? row.selectedGuildTag ?? null;
        entry.gw2mistsTeam = row.teamName ?? null;
      }
    }
  }

  // 5. Ausgabe
  const all = Array.from(results.values());
  const byStatus = {
    ACTIVE_BY_KILLS: all.filter((r) => r.status === "ACTIVE_BY_KILLS"),
    ACTIVE_BY_FALLBACK: all.filter((r) => r.status === "ACTIVE_BY_FALLBACK"),
    LOW_ACTIVITY: all.filter((r) => r.status === "LOW_ACTIVITY"),
    NO_SEASON_DATA: all.filter((r) => r.status === "NO_SEASON_DATA"),
  };

  console.log("\n================ ZUSAMMENFASSUNG ================");
  console.log(`✅ Aktiv über Kills (>= ${opts.minKills}): ${byStatus.ACTIVE_BY_KILLS.length}`);
  console.log(`🟡 Aktiv über Fallback-Stats:            ${byStatus.ACTIVE_BY_FALLBACK.length}`);
  console.log(`⚠️  Geringe Aktivität (unter Schwellen): ${byStatus.LOW_ACTIVITY.length}`);
  console.log(`❓ Keine Season-Daten auf gw2mists:      ${byStatus.NO_SEASON_DATA.length}`);

  if (byStatus.ACTIVE_BY_FALLBACK.length > 0) {
    console.log("\n--- Aktiv über Fallback-Stats ---");
    for (const r of byStatus.ACTIVE_BY_FALLBACK) {
      console.log(
        `  ${r.accountName} [${r.guildTags}] -> kills=${r.kills}, ${r.matchedStat}=${r.matchedValue}`
      );
    }
  }

  if (byStatus.LOW_ACTIVITY.length > 0) {
    console.log("\n--- Geringe Aktivität ---");
    for (const r of byStatus.LOW_ACTIVITY) {
      console.log(
        `  ${r.accountName} [${r.guildTags}] -> ${JSON.stringify(r.checkedStats)}`
      );
    }
  }

  if (byStatus.NO_SEASON_DATA.length > 0) {
    console.log("\n--- Keine Season-Daten auf gw2mists (erste 30) ---");
    for (const r of byStatus.NO_SEASON_DATA.slice(0, 30)) {
      const weeklyInfo =
        r.weeklyExists === undefined
          ? ""
          : r.weeklyExists
          ? " (gw2mists-Profil vorhanden, 0 Season-Kills)"
          : " (nicht auf gw2mists gefunden)";
      console.log(`  ${r.accountName} [${r.guildTags}]${weeklyInfo}`);
    }
    if (byStatus.NO_SEASON_DATA.length > 30) {
      console.log(`  ... und ${byStatus.NO_SEASON_DATA.length - 30} weitere`);
    }
  }

  if (opts.csvPath) {
    const header = "accountName,guildTags,status,kills,maxKills,matchedStat,matchedValue,weeklyExists,checkedStats\n";
    const rows = all.map((r) =>
      [
        JSON.stringify(r.accountName),
        JSON.stringify(r.guildTags),
        r.status,
        r.kills ?? "",
        r.maxKills ?? "",
        r.matchedStat ?? "",
        r.matchedValue ?? "",
        r.weeklyExists ?? "",
        JSON.stringify(JSON.stringify(r.checkedStats)),
      ].join(",")
    );
    fs.writeFileSync(opts.csvPath, header + rows.join("\n"), "utf8");
    console.log(`\n💾 CSV exportiert nach: ${opts.csvPath}`);
  }
}

main().catch((err) => {
  console.error("❌ Fehler:", err);
  process.exit(1);
});
