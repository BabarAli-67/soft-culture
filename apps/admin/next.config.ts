import path from "node:path";
import type { NextConfig } from "next";

/**
 * The content security policy is written per request in src/proxy.ts, because
 * each page carries its own nonce and a header set here would be the same for
 * every page. Only the headers that never change are set below.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // The panel is never framed, and never indexed.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // A self-contained server/ folder, so the image carries no node_modules tree.
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: { root: path.join(__dirname, "../..") },
  // Lets a page answer with a real 403 through forbidden().
  experimental: { authInterrupts: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
