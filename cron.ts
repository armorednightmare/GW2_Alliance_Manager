import { db } from "./lib/firebase-admin";
import { syncAllGuildRosters } from "./lib/gw2api";
import { syncGw2MistsActivity } from "./lib/gw2mists";
import { checkSeasonRollover } from "./lib/season";
import { createJobRunId, withJob } from "./lib/job-log";


async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}



async function runCron() {
  console.log("🛠️ Background Auto-Sync Worker started.");



  while (true) {
    let intervalMinutes = 60; // Default

    try {
      const settingsSnapshot = await db.collection("settings").doc("system").get();
      const settings = settingsSnapshot.exists ? settingsSnapshot.data() : null;
      if (settings?.apiSyncInterval) {
        intervalMinutes = settings.apiSyncInterval;
      }

    } catch (e: any) {
      console.error("Cron Firestore lookup failed:", e.message);
    }

    // Convert minutes to milliseconds
    const waitMs = intervalMinutes * 60 * 1000;
    console.log(`⏳ Next sync in ${intervalMinutes} minutes.`);

    // Wait before triggering sync to avoid immediate run on every dev reload
    await sleep(waitMs);

    console.log("🔄 Starting scheduled GW2 roster sync...");
    try {
      const runId = createJobRunId();
      const logs = await withJob("cron/roster-sync", runId, () => syncAllGuildRosters({ runId }));
      console.log(`✅ Sync completed. Changes: ${logs.length}`);
      // Season-Rollover vor dem GW2Mists-Sync prüfen (alte Season sichern, bevor neue Kills geschrieben werden)
      let upcomingSeasonStartUtc: string | undefined;
      try {
        const seasonResult = await withJob("cron/season-check", runId, () => checkSeasonRollover());
        upcomingSeasonStartUtc = seasonResult.seasonStartUtc;
        console.log(`📅 ${seasonResult.logs.join(" ")}`);
      } catch (seasonErr: any) {
        console.error("❌ Season Rollover Error:", seasonErr.message);
      }
      const mistsLogs = await withJob("cron/gw2mists-sync", runId, () =>
        syncGw2MistsActivity(undefined, { runId, seasonStartUtc: upcomingSeasonStartUtc })
      );
      console.log(`✅ GW2Mists sync: ${mistsLogs[mistsLogs.length - 1]}`);
    } catch (e: any) {
      console.error("❌ Sync Error:", e.message);
    }
  }
}

// Ensure Node gracefully exits
process.on('SIGINT', async () => {
  console.log("Cron shutting down...");
  process.exit(0);
});

// Start the loop
runCron();
