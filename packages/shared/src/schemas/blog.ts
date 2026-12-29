import { z } from "zod";
import { idSchema, slugSchema } from "./common.js";

export const blogCategorySchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string(),
});
export const blogCategoriesListSchema = z.object({ categories: z.array(blogCategorySchema) });
export const blogCategoryWriteSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(1).max(80),
});

export const blogPostCardSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  title: z.string(),
  description: z.string(),
  coverImageUrl: z.string(),
  publishAt: z.iso.datetime(),
  category: blogCategorySchema.nullable(),
});
export const blogListSchema = z.object({
  posts: z.array(blogPostCardSchema),
  page: z.int().positive(),
  pages: z.int().positive(),
  total: z.int().nonnegative(),
});

export const blogPostSchema = blogPostCardSchema.extend({
  body: z.string(),
  relatedProductIds: z.array(idSchema),
});

export const adminBlogPostSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  title: z.string(),
  description: z.string(),
  coverImageUrl: z.string(),
  body: z.string(),
  publishAt: z.iso.datetime().nullable(),
  categoryId: idSchema.nullable(),
  relatedProductIds: z.array(idSchema),
});
export const adminBlogListSchema = z.object({ posts: z.array(adminBlogPostSchema) });

export const adminBlogPostWriteSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(320),
  coverImageUrl: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(60_000),
  publishAt: z.iso.datetime().nullable(),
  categoryId: idSchema.nullable(),
  relatedProductIds: z.array(idSchema).max(10).default([]),
});

export const contactRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  phone: z.string().trim().max(40).optional(),
  subject: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(4_000),
  /** Hidden field: a bot fills it, a human cannot see it. */
  website: z.string().max(0).optional(),
  /** "I am a person" box — a very light check that a human ticked. */
  iAmHuman: z.literal(true),
});
export const contactResponseSchema = z.object({ ok: z.literal(true) });
