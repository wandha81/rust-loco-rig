import type { NextConfig } from "next";

/**
 * Extra origins allowed to reach the dev server (next dev), comma-separated, e.g.
 * DEV_ALLOWED_ORIGINS="myhost.example.com,tunnel.example.com". Empty by default.
 * Entries are passed through to Next's allowedDevOrigins; leave unset in committed configs.
 */
const devAllowedOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

/**
 * Backend layer (Loco × Rig simulation kernel). rimora is the frontend layer of
 * this monorepo; governed workflow state (runs, gates, decisions, ledger) lives
 * in the Rust backend. The browser only ever uses relative URLs — the Next.js
 * server proxies /backend/api/* to the backend, so no cross-origin or
 * host-specific call is needed. Override the target with LOCO_BACKEND_URL.
 */
const locoBackendUrl = process.env.LOCO_BACKEND_URL ?? "http://127.0.0.1:5150";

const nextConfig: NextConfig = {
  // Runtime migrations are read from disk when the app first accesses its workspace.
  outputFileTracingIncludes: {
    "/*": ["./drizzle/**/*"],
  },
  allowedDevOrigins: ["http://localhost:3000", ...devAllowedOrigins],
  async rewrites() {
    return [
      {
        // Frontend → backend boundary: Rust/Loco serves /api/*; the frontend
        // reaches it through the relative /backend/api/* prefix.
        source: "/backend/api/:path*",
        destination: `${locoBackendUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
