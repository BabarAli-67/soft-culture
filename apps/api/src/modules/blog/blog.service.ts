import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "../shop/clock.js";
import { sanitizeHtml } from "./sanitize-html.js";

const PAGE_SIZE = 12;

@Injectable()
export class BlogService {
  constructor(private readonly prisma: PrismaService, private readonly clock: Clock) {}

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such branch");
    return branch.id;
  }

  /** Posts the public API returns: approved and already published. */
  async publicList(branchSlug: string, page: number) {
    const branch = await this.prisma.branch.findUnique({ where: { slug: branchSlug }, select: { id: true } });
    if (!branch) return { posts: [], page: 1, pages: 1, total: 0 };
    const where = {
      branchId: branch.id,
      publishAt: { not: null, lte: this.clock.now() },
    } as const;
    const total = await this.prisma.blogPost.count({ where });
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const safePage = Math.min(Math.max(1, page), pages);
    const rows = await this.prisma.blogPost.findMany({
      where,
      orderBy: { publishAt: "desc" },
      skip: (safePage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, slug: true, title: true, description: true, coverImageUrl: true, publishAt: true,
        category: { select: { id: true, slug: true, name: true } },
      },
    });
    return {
      posts: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        description: row.description,
        coverImageUrl: row.coverImageUrl,
        publishAt: (row.publishAt ?? new Date()).toISOString(),
        category: row.category,
      })),
      page: safePage,
      pages,
      total,
    };
  }

  async publicGet(branchSlug: string, postSlug: string) {
    const branch = await this.prisma.branch.findUnique({ where: { slug: branchSlug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such post");
    const row = await this.prisma.blogPost.findUnique({
      where: { branchId_slug: { branchId: branch.id, slug: postSlug } },
      include: { category: true },
    });
    if (!row || !row.publishAt || row.publishAt > this.clock.now()) {
      throw new NotFoundException("No such post");
    }
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      coverImageUrl: row.coverImageUrl,
      publishAt: row.publishAt.toISOString(),
      category: row.category ? { id: row.category.id, slug: row.category.slug, name: row.category.name } : null,
      body: row.body,
      relatedProductIds: row.relatedProductIds,
    };
  }

  /** All slugs the sitemap lists. */
  async publicSlugs(branchSlug: string): Promise<{ slug: string; publishAt: Date }[]> {
    const branch = await this.prisma.branch.findUnique({ where: { slug: branchSlug }, select: { id: true } });
    if (!branch) return [];
    const rows = await this.prisma.blogPost.findMany({
      where: { branchId: branch.id, publishAt: { not: null, lte: this.clock.now() } },
      select: { slug: true, publishAt: true },
    });
    return rows.flatMap((row) => (row.publishAt ? [{ slug: row.slug, publishAt: row.publishAt }] : []));
  }

  async adminList(branchId: string) {
    const rows = await this.prisma.blogPost.findMany({
      where: { branchId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      coverImageUrl: row.coverImageUrl,
      body: row.body,
      publishAt: row.publishAt?.toISOString() ?? null,
      categoryId: row.categoryId,
      relatedProductIds: row.relatedProductIds,
    }));
  }

  async adminCreate(branchId: string, input: {
    slug: string;
    title: string;
    description: string;
    coverImageUrl: string;
    body: string;
    publishAt: string | null;
    categoryId: string | null;
    relatedProductIds: string[];
  }) {
    return this.prisma.blogPost.create({
      data: {
        branchId,
        slug: input.slug,
        title: input.title,
        description: input.description,
        coverImageUrl: input.coverImageUrl,
        body: sanitizeHtml(input.body),
        publishAt: input.publishAt ? new Date(input.publishAt) : null,
        categoryId: input.categoryId,
        relatedProductIds: input.relatedProductIds,
      },
    });
  }

  async adminUpdate(id: string, input: {
    slug: string;
    title: string;
    description: string;
    coverImageUrl: string;
    body: string;
    publishAt: string | null;
    categoryId: string | null;
    relatedProductIds: string[];
  }) {
    return this.prisma.blogPost.update({
      where: { id },
      data: {
        slug: input.slug,
        title: input.title,
        description: input.description,
        coverImageUrl: input.coverImageUrl,
        body: sanitizeHtml(input.body),
        publishAt: input.publishAt ? new Date(input.publishAt) : null,
        categoryId: input.categoryId,
        relatedProductIds: input.relatedProductIds,
      },
    });
  }

  async adminDelete(id: string) {
    await this.prisma.blogPost.delete({ where: { id } });
  }

  async listCategories(branchId: string) {
    const categories = await this.prisma.blogCategory.findMany({
      where: { branchId },
      orderBy: { name: "asc" },
      select: { id: true, slug: true, name: true },
    });
    return categories;
  }

  async createCategory(branchId: string, input: { slug: string; name: string }) {
    return this.prisma.blogCategory.create({ data: { branchId, slug: input.slug, name: input.name } });
  }
}
