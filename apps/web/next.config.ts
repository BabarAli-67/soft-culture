import path from "node:path";
import type { NextConfig } from "next";

/** Where the API lives, so the pages are allowed to call it. */
const api = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/**
 * What the pages may load. Enforced, not merely reported.
 *
 * Scripts stay at 'unsafe-inline' here, deliberately. A nonce has to be made
 * per request, which means every page is rendered per request: the home page
 * would lose its prerender and the hero frames their place at the edge. This
 * site renders nothing a visitor typed and embeds no third-party script, so
 * what the policy is really for is the rest of it — no script from another
 * origin, no eval, no plugins, no framing, no form posted somewhere else — and
 * all of that is now refused rather than logged. The staff panel, which handles
 * sessions and orders, does use nonces and refuses inline script outright.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  // Next.js starts the page with inline scripts. React needs eval in development only.
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  // GSAP and Motion animate through inline styles.
  "style-src 'self' 'unsafe-inline'",
  // data: is the film grain, blob: the hero frames in browsers without createImageBitmap.
  "img-src 'self' data: blob:",
  // The menu and the checkout talk to the API on its own address.
  `connect-src 'self' ${api} ${api.replace(/^http/, "ws")}`,
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(process.env.NODE_ENV === "development" ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  // This host only: add includeSubDomains once every subdomain is known to use HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // X-Frame-Options covers browsers older than frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  // A self-contained server/ folder, so the image carries no node_modules tree.
  output: "standalone",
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
