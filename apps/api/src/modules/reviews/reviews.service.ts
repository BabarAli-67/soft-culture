import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";

const MIN_RATINGS_FOR_FAVOURITES = 5;

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such branch");
    return branch.id;
  }

  async viewByToken(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        code: true,
        status: true,
        review: { select: { id: true } },
        items: { orderBy: { id: "asc" }, take: 1, select: { nameSnapshot: true, productId: true } },
      },
    });
    if (!order) throw new NotFoundException("No order for that link");
    const first = order.items[0];
    if (!first) throw new NotFoundException("That order has no items to rate");
    return {
      orderCode: order.code,
      productName: first.nameSnapshot,
      alreadyRated: order.review !== null,
    };
  }

  async submit(orderId: string, stars: number, comment: string | undefined): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        branchId: true,
        status: true,
        review: { select: { id: true } },
        items: { orderBy: { id: "asc" }, take: 1, select: { productId: true } },
      },
    });
    if (!order) throw new NotFoundException("No order for that link");
    if (order.review !== null) throw new BadRequestException("That order has already been rated");
    if (order.status !== "DELIVERED" && order.status !== "PICKED_UP") {
      throw new BadRequestException("Only a completed order can be rated");
    }
    const first = order.items[0];
    if (!first) throw new BadRequestException("That order has no items");
    await this.prisma.orderReview.create({
      data: {
        orderId,
        branchId: order.branchId,
        productId: first.productId,
        stars,
        comment: comment?.trim() || null,
        approved: false,
      },
    });
  }

  /** Moderation queue for the panel. */
  async listForAdmin(branchId: string, approved?: boolean) {
    const rows = await this.prisma.orderReview.findMany({
      where: { branchId, ...(approved === undefined ? {} : { approved }) },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        stars: true,
        comment: true,
        approved: true,
        createdAt: true,
        order: { select: { code: true, items: { orderBy: { id: "asc" }, take: 1, select: { nameSnapshot: true } } } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      orderCode: row.order.code,
      productName: row.order.items[0]?.nameSnapshot ?? "",
      stars: row.stars,
      comment: row.comment,
      approved: row.approved,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async setApproval(id: string, approved: boolean): Promise<void> {
    await this.prisma.orderReview.update({ where: { id }, data: { approved } });
  }

  /** Favourites row: products with at least five approved ratings, ordered by
   *  average stars then rating count. Ordering is deterministic (AC-5.4-4). */
  async favourites(branchSlug: string) {
    const branch = await this.prisma.branch.findUnique({ where: { slug: branchSlug }, select: { id: true } });
    if (!branch) return [];
    const grouped = await this.prisma.orderReview.groupBy({
      by: ["productId"],
      where: { branchId: branch.id, approved: true },
      _avg: { stars: true },
      _count: { _all: true },
    });
    const ready = grouped
      .filter((row) => row._count._all >= MIN_RATINGS_FOR_FAVOURITES)
      .sort((a, b) => {
        const da = (b._avg.stars ?? 0) - (a._avg.stars ?? 0);
        if (da !== 0) return da;
        const dc = b._count._all - a._count._all;
        if (dc !== 0) return dc;
        return a.productId.localeCompare(b.productId);
      })
      .slice(0, 12);
    if (ready.length === 0) return [];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ready.map((row) => row.productId) }, isArchived: false },
      select: { id: true, slug: true, name: true, imageUrl: true },
    });
    const byId = new Map(products.map((product) => [product.id, product]));
    return ready.flatMap((row) => {
      const product = byId.get(row.productId);
      if (!product) return [];
      return [{
        productId: product.id,
        slug: product.slug,
        name: product.name,
        imageUrl: product.imageUrl,
        averageStars: Math.round((row._avg.stars ?? 0) * 10) / 10,
        ratingCount: row._count._all,
      }];
    });
  }
}
