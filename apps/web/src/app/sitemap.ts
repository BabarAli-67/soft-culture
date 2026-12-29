import type { MetadataRoute } from "next";
import { getBlogList, getMenu } from "@/lib/api";

function siteUrl(): string {
  const value = process.env.NEXT_PUBLIC_SITE_URL;
  return value && /^https?:\/\//.test(value) ? value.replace(/\/$/, "") : "http://localhost:3000";
}

/** Reads every published post, across pages, for the sitemap only. */
async function allPosts() {
  const out: { slug: string; publishAt: string }[] = [];
  let page = 1;
  // Hard cap at 20 pages: the sitemap is not for the archive, it is for crawlers.
  while (page <= 20) {
    try {
      const list = await getBlogList(page);
      for (const post of list.posts) out.push({ slug: post.slug, publishAt: post.publishAt });
      if (page >= list.pages) break;
      page += 1;
    } catch {
      break;
    }
  }
  return out;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const now = new Date();

  const menu = await getMenu().catch(() => null);
  const products = menu
    ? menu.categories.flatMap((category) => category.products.map((product) => ({ slug: product.slug })))
    : [];

  const posts = await allPosts();

  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/menu`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/blog`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/contact`, lastModified: now, changeFrequency: "yearly", priority: 0.5 },
    ...products.map((product) => ({
      url: `${base}/menu/${product.slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...posts.map((post) => ({
      url: `${base}/blog/${post.slug}`,
      lastModified: new Date(post.publishAt),
      changeFrequency: "yearly" as const,
      priority: 0.6,
    })),
  ];
}
