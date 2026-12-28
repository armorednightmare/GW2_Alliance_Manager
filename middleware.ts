import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import nextAuthMiddleware from "next-auth/middleware";
import { getToken } from "next-auth/jwt";
import { logUserActivity } from "@/lib/activity-log";

/**
 * Aktivitäts-Logging: Jede echte Nutzer-Navigation eines eingeloggten Users
 * wird als VISIT-Zeile in Cloud Logging geschrieben (Pfad ohne Query-String,
 * keine Tokens/IPs). Erfasst werden:
 * - voller Reload/Direktaufruf (Accept: text/html),
 * - Client-Navigation ohne Reload (RSC-Payload, aber NICHT Prefetch).
 * Hover-Prefetches (`next-router-prefetch` / `purpose: prefetch`) sind keine
 * Besuche und werden ausgefiltert. Der Schutz (next-auth/middleware) bleibt
 * unverändert wirksam; Logging darf die Anfrage nie brechen.
 */
async function visitLoggingMiddleware(request: NextRequest) {
  const accept = request.headers.get("accept") || "";
  const isHtmlNavigation = accept.includes("text/html");
  const isPrefetch =
    request.headers.has("next-router-prefetch") ||
    (request.headers.get("purpose") || "").toLowerCase().includes("prefetch");
  const isClientNavigation = request.headers.has("rsc") && !isPrefetch;

  if (!isPrefetch && (isHtmlNavigation || isClientNavigation)) {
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
          navigationType: isClientNavigation ? "client" : "full",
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
