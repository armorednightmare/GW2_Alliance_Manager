import { NextResponse } from "next/server";
import { createJobRunId, logJobEvent } from "@/lib/job-log";

export const dynamic = "force-dynamic";

/**
 * Selbst-Fortsetzung des Accumulated-Backfills: Der nächste 48h-Teilschritt
 * wird per HTTP-Request an diesen Endpunkt angestoßen (Bearer CRON_SECRET
 * oder Google-OIDC wie bei /api/cron/sync). Jeder Schritt läuft in seinem
 * eigenen Request unter dem Timeout; die Kette stoppt bei einem Fehler.
 * Primäres Auslösen bleibt der manuelle Admin-Button.
 */
async function handle(request: Request) {
  const runId = createJobRunId();

  const authHeader = request.headers.get("Authorization");
  if (!authHeader) {
    logJobEvent({ job: "cron/accumulated-backfill", runId, phase: "error", error: "Missing Authorization header" });
    return NextResponse.json({ success: false, error: "Missing Authorization header" }, { status: 401 });
  }

  const token = authHeader.split(" ")[1] || authHeader;
  const customSecret = process.env.CRON_SECRET;
  if (!customSecret) {
    logJobEvent({ job: "cron/accumulated-backfill", runId, phase: "error", error: "CRON_SECRET not configured" });
    return NextResponse.json({ success: false, error: "CRON_SECRET not configured" }, { status: 500 });
  }
  const isSecretMatch = token === customSecret || authHeader === `Bearer ${customSecret}`;

  if (!isSecretMatch) {
    try {
      const { OAuth2Client } = await import("google-auth-library");
      const client = new OAuth2Client();
      const ticket = await client.verifyIdToken({ idToken: token });
      const payload = ticket.getPayload();
      if (!payload?.email?.includes("gserviceaccount.com")) {
        throw new Error("Invalid token source");
      }
    } catch (e: any) {
      logJobEvent({ job: "cron/accumulated-backfill", runId, phase: "error", error: e.message });
      return NextResponse.json({ success: false, error: "Unauthorized", details: e.message }, { status: 401 });
    }
  }

  try {
    const host = request.headers.get("host");
    const { backfillAccumulatedActivity } = await import("@/lib/gw2mists");
    const result = await backfillAccumulatedActivity({
      bypassCooldown: true,
      runId,
      baseUrl: host ? `https://${host}` : undefined,
    });
    return NextResponse.json({ success: true, job: "cron/accumulated-backfill", runId, ...result });
  } catch (e: any) {
    console.error("[cron/accumulated-backfill] Error:", e?.message || e);
    return NextResponse.json({ success: false, error: e.message, job: "cron/accumulated-backfill", runId }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET() {
  return NextResponse.json({ success: false, error: "Method not allowed" }, { status: 405 });
}
