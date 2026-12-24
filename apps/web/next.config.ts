import path from "node:path";
import type { NextConfig } from "next";

/**
 * What the pages may load. Report-only: the browser logs a violation but blocks
 * nothing. Enforcing it needs nonces in place of script 'unsafe-inline' (SC-4.7).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  // Next.js starts the page with inline scripts. React needs eval in development only.
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  // GSAP and Motion animate through inline styles.
  "style-src 'self' 'unsafe-inline'",
  // data: is the film grain, blob: the hero frames in browsers without createImageBitmap.
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  // This host only: add includeSubDomains once every subdomain is known to use HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Enforced, unlike the policy below. X-Frame-Options covers older browsers.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicy },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // a stray lockfile in the user's home dir would otherwise be picked as the workspace root
  turbopack: { root: path.join(__dirname, "../..") },
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 828, 1080, 1280, 1600, 1920, 2560],
    qualities: [70, 80, 85],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Hero frames are content-addressed by the extractor run; cache hard.
      {
        source: "/frames/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
