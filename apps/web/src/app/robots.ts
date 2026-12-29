import type { MetadataRoute } from "next";

function siteUrl(): string {
  const value = process.env.NEXT_PUBLIC_SITE_URL;
  return value && /^https?:\/\//.test(value) ? value.replace(/\/$/, "") : "http://localhost:3000";
}

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/account", "/rider", "/review", "/reorder", "/order", "/track-order", "/api"] },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
