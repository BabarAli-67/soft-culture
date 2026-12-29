import { blogListSchema, blogPostSchema } from "@sc/shared";
import type { z } from "zod";
import { apiGet, type CachePolicy } from "./client";

const BLOG_CACHE: CachePolicy = { revalidate: 60, tags: ["blog"] };

export type BlogList = z.infer<typeof blogListSchema>;
export type BlogPost = z.infer<typeof blogPostSchema>;

export function getBlogList(page: number = 1, branch?: string): Promise<BlogList> {
  return apiGet("/blog", blogListSchema, { cache: BLOG_CACHE, query: { branch, page: String(page) } });
}

export function getBlogPost(slug: string, branch?: string): Promise<BlogPost> {
  return apiGet(`/blog/${encodeURIComponent(slug)}`, blogPostSchema, { cache: BLOG_CACHE, query: { branch } });
}
