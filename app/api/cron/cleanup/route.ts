import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";

export const dynamic = 'force-dynamic';

// Nur POST: GET mit Schreibzugriffen nicht von Proxies/Crawlern auslösbar machen.
// Kein Fallback-Secret: ohne CRON_SECRET ist der Endpunkt gesperrt.
async function handle(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ success: false, error: "Server configuration error" }, { status: 500 });
  }
  const authHeader = request.headers.get("Authorization");
  const expectedToken = `Bearer ${cronSecret}`;
  
  // Quick auth check (you can trigger this manually with the secret)
  if (authHeader !== expectedToken) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const membersSnap = await db.collection("members").get();
    let updatedCount = 0;

    for (const doc of membersSnap.docs) {
      const data = doc.data();
      if (!data.guilds) continue;

      const uniqueGuilds = new Map();
      let hasDuplicates = false;

      for (const g of data.guilds) {
        if (uniqueGuilds.has(g.id)) {
          hasDuplicates = true;
        }
        uniqueGuilds.set(g.id, g);
      }

      const newGuildsArray = Array.from(uniqueGuilds.values());
      const guildIds = newGuildsArray.map(g => g.id);

      if (hasDuplicates || !data.guildIds) {
        await doc.ref.update({
          guilds: newGuildsArray,
          guildIds: guildIds
        });
        updatedCount++;
      }
    }

    return NextResponse.json({ success: true, message: `Cleaned up ${updatedCount} members.` });
  } catch(e: any) {
    console.error("[cron/cleanup] Error:", e?.message || e);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET() {
  return NextResponse.json({ success: false, error: "Method not allowed" }, { status: 405 });
}
