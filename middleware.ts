import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import nextAuthMiddleware from "next-auth/middleware";
import { getToken } from "next-auth/jwt";
import { logUserActivity } from "@/lib/activity-log";

/**
 * Aktivitäts-Logging: Jede echte Seiten-Navigation eines eingeloggten Users
 * wird als VISIT-Zeile in Cloud Logging geschrieben (Pfad ohne Query-String,
 * keine Tokens/IPs). Prefetch/RSC-Payloads werden ausgefiltert – sie sind
 * keine Nutzerbesuche. Der Schutz (next-auth/middleware) bleibt unverändert
 * davor/dahinter wirksam; Logging darf die Anfrage nie brechen.
 */
async function visitLoggingMiddleware(request: NextRequest) {
  const accept = request.headers.get("accept") || "";
  const isHtmlNavigation = accept.includes("text/html");
  const isRsc = request.headers.has("rsc") || request.headers.has("next-router-prefetch");
  if (isHtmlNavigation && !isRsc) {
    try {
      const token: any = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
      if (token?.id || token?.email || token?.name) {
        logUserActivity({
          event: "VISIT",
          userId: token.id ?? null,
          name: token.name ?? null,
          email: token.email ?? null,
          role: token.role ?? null,
          path: request.nextUrl.pathname,
        });
      }
    } catch {
      // Best effort – Logging darf Anfragen nie brechen.
    }
  }
  return NextResponse.next();
}

export default async function middleware(request: NextRequest) {
  const authResponse = await (nextAuthMiddleware as any)(request);
  if (authResponse && authResponse.status !== 200) return authResponse;
  return visitLoggingMiddleware(request);
}

export const config = {
  // Protect all routes except /login, /api, and Next.js static files
  matcher: ["/((?!login|api|_next/static|_next/image|favicon.ico).*)"],
};
