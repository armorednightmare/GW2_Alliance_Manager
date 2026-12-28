import { execSync } from "child_process";

let commitHash = "unknown";
let buildTime = new Date().toISOString();

try {
  commitHash = execSync("git rev-parse --short HEAD").toString().trim();
} catch (e) {
  // Git command fallback if git is not installed/initialized
}

/**
 * Security-Header für alle Routen (App Hosting / CDN).
 * CSP bewusst vorerst nur als Report-Only (keine Enforcement-Regression),
 * bis die Reports in den Logs ausgewertet wurden – danach auf
 * Content-Security-Policy (ohne -Report-Only) umstellen.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Content-Security-Policy-Report-Only",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://api.guildwars2.com https://api.gw2mists.com https://discord.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  experimental: {
    serverComponentsExternalPackages: ["firebase-admin"],
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: '**',
      },
    ],
  },
  env: {
    NEXT_PUBLIC_GIT_COMMIT_HASH: commitHash,
    NEXT_PUBLIC_BUILD_DATE: buildTime,
  },
};

export default nextConfig;
