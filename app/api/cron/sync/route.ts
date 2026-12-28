import { NextResponse } from "next/server";
import { syncAllGuildRosters } from "@/lib/gw2api";
import { createJobRunId, logJobEvent, withJob } from "@/lib/job-log";

export const dynamic = 'force-dynamic';

// This could be called by a Cron Service like Vercel Cron or a raw curl request
async function handle(request: Request) {
  const runId = createJobRunId();
  const routeStartedAt = Date.now();
  logJobEvent({ job: "cron/http-request", runId, phase: "start", path: "/api/cron/sync" });

  const authHeader = request.headers.get("Authorization");
  if (!authHeader) {
    logJobEvent({ job: "cron/auth", runId, phase: "error", error: "Missing Authorization header" });
    return NextResponse.json({ success: false, error: "Missing Authorization header", job: "cron/auth", runId }, { status: 401 });
  }

  const token = authHeader.split(" ")[1] || authHeader;
  const customSecret = process.env.CRON_SECRET;
  const isSecretMatch = (token === customSecret) || (authHeader === `Bearer ${customSecret}`);

  if (customSecret && isSecretMatch) {
    // Authorized via secret
  } else {
    // Try Google OIDC Verification
    try {
      const { OAuth2Client } = await import("google-auth-library");
      const client = new OAuth2Client();
      const ticket = await client.verifyIdToken({ idToken: token });
      const payload = ticket.getPayload();
      
      if (!payload?.email?.includes("gserviceaccount.com")) {
        throw new Error("Invalid token source");
      }
      
      console.log(`Verified OIDC request from ${payload.email}`);
    } catch (e: any) {
      console.error("Auth Error:", e.message);
      logJobEvent({ job: "cron/auth", runId, phase: "error", error: e.message });
      return NextResponse.json({ success: false, error: "Unauthorized", details: e.message, job: "cron/auth", runId }, { status: 401 });
    }
  }

  try {
    let logs: string[] = [];

    // Season-Rollover zuerst prüfen (vor jedem GW2Mists-Sync, der die Kills
    // der neuen Season schreiben würde) – läuft bei jedem Scheduler-Ping,
    // unabhängig vom Roster-Sync-Intervall. Die Lockout-Abfrage ist klein.
    let upcomingSeasonStartUtc: string | undefined;
    try {
      const { checkSeasonRollover } = await import("@/lib/season");
      const seasonResult = await withJob("cron/season-check", runId, () => checkSeasonRollover());
      upcomingSeasonStartUtc = seasonResult.seasonStartUtc;
      logs.push(...seasonResult.logs);
    } catch (seasonErr: any) {
      console.error("Season Rollover Error:", seasonErr.message);
      logs.push(`[cron/season-check] Season-Rollover Fehler: ${seasonErr.message}`);
    }

    const { db } = await import("@/lib/firebase-admin");
    const settingsDoc = await withJob("cron/settings-read", runId, () =>
      db.collection("settings").doc("system").get()
    );
    const settings = settingsDoc.exists ? settingsDoc.data() : {};

    // Check Sync Interval
    const apiSyncInterval = settings?.apiSyncInterval || 10;
    const lastSyncDate = settings?.lastSync?.toDate ? settings.lastSync.toDate() : null;
    let shouldSync = true;

    if (lastSyncDate) {
      const minutesSinceLastSync = (Date.now() - lastSyncDate.getTime()) / (1000 * 60);
      // We use a small buffer (0.5 mins) to account for slight cron timing variations
      if (minutesSinceLastSync < (apiSyncInterval - 0.5)) {
        shouldSync = false;
      }
    }

    if (shouldSync) {
      const rosterLogs = await withJob("cron/roster-sync", runId, () => syncAllGuildRosters({ runId }));
      logs.push(...rosterLogs);
      await db.collection("settings").doc("system").set({ lastSync: new Date() }, { merge: true });
    }

    // GW2Mists-Sync entkoppelt vom Roster-Intervall: Das Stunden-Bucket-Gate
    // in syncGw2MistsActivity sorgt dafür, dass der Sync zur vollen Stunde
    // (erster Scheduler-Ping von HH:00) läuft und danach in dieser Stunde
    // übersprungen wird. Der Season-Check oben lief bereits vor diesem Block.
    try {
      const { syncGw2MistsActivity } = await import("@/lib/gw2mists");
      const mistsLogs = await withJob("cron/gw2mists-sync", runId, () =>
        syncGw2MistsActivity(undefined, { runId, seasonStartUtc: upcomingSeasonStartUtc })
      );
      logs.push(...mistsLogs);
    } catch (mistsErr: any) {
      console.error("GW2Mists Cron Sync Error:", mistsErr.message);
      logs.push(`[cron/gw2mists-sync] GW2Mists Sync Fehler: ${mistsErr.message}`);
    }

    if (shouldSync) {
      const { revalidateTag } = await import("next/cache");
      revalidateTag("members");
    }


    logJobEvent({ job: "cron/http-request", runId, phase: "done", elapsedMs: Date.now() - routeStartedAt, syncRan: shouldSync });
    return NextResponse.json({
      success: true,
      syncRan: shouldSync,
      changes: logs.length,
      job: "cron/http-request",
      runId,

      logs
    });
  } catch(e: any) {
    logJobEvent({ job: "cron/http-request", runId, phase: "error", elapsedMs: Date.now() - routeStartedAt, error: e.message });
    return NextResponse.json({ success: false, error: e.message, job: "cron/http-request", runId }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET() {
  // Nur POST: schreibende Cron-Logik nicht per GET/Crawler auslösen.
  return NextResponse.json({ success: false, error: "Method not allowed" }, { status: 405 });
}
