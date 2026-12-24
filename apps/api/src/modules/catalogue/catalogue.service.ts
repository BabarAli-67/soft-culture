import { Injectable, NotFoundException } from "@nestjs/common";
import type { MenuResponse, Product, ProductResponse } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";

// The id breaks ties: without it, equal rows could swap places and change the ETag.
const inOrder = [{ sortOrder: "asc" }, { id: "asc" }] satisfies Prisma.ProductOrderByWithRelationInput[];

const withAddOns = {
  addOnGroups: {
    where: { group: { isArchived: false } },
    orderBy: [{ sortOrder: "asc" }, { groupId: "asc" }],
    include: { group: { include: { options: { where: { isArchived: false }, orderBy: inOrder } } } },
  },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof withAddOns }>;

/** Names every field, so a new column never becomes public by accident. */
function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    basePricePaisa: Number(row.basePricePaisa),
    tags: row.tags,
    temperature: row.temperature,
    caffeine: row.caffeine,
    imageUrl: row.imageUrl,
    isFeatured: row.isFeatured,
    soldOut: !row.isAvailable,
    groups: row.addOnGroups
      .filter(({ group }) => group.options.length > 0)
      .map(({ group }) => ({
        id: group.id,
        name: group.name,
        type: group.type,
        min: group.min,
        max: group.max,
        required: group.required,
        options: group.options.map((option) => ({
          id: option.id,
          name: option.name,
          pricePaisa: Number(option.pricePaisa),
          isAvailable: option.isAvailable,
        })),
      })),
  };
}

@Injectable()
export class CatalogueService {
  constructor(private readonly prisma: PrismaService) {}

  /** Everything a customer can see. A category without products is included, empty. */
  async menu(branch: string): Promise<MenuResponse> {
    const found = await this.prisma.branch.findUnique({
      where: { slug: branch },
      select: {
        categories: {
          where: { isVisible: true, isArchived: false },
          orderBy: inOrder,
          include: { products: { where: { isArchived: false }, orderBy: inOrder, include: withAddOns } },
        },
      },
    });
    if (!found) throw new NotFoundException(`No branch called "${branch}"`);
    return {
      categories: found.categories.map(({ id, slug, name, products }) => ({ id, slug, name, products: products.map(toProduct) })),
    };
  }

  /** The product, or the slug it has now when `slug` is one it used to have. */
  async product(branch: string, slug: string): Promise<{ product: ProductResponse } | { movedTo: string }> {
    const onTheMenu = { isArchived: false, category: { isVisible: true, isArchived: false, branch: { slug: branch } } };
    const row = await this.prisma.product.findFirst({ where: { slug, ...onTheMenu }, include: { ...withAddOns, category: true } });
    if (row) {
      const { id, slug: categorySlug, name } = row.category;
      return { product: { ...toProduct(row), category: { id, slug: categorySlug, name } } };
    }

    const renamed = await this.prisma.product.findFirst({
      where: { previousSlugs: { has: slug }, ...onTheMenu },
      orderBy: { updatedAt: "desc" },
      select: { slug: true },
    });
    if (renamed) return { movedTo: renamed.slug };
    throw new NotFoundException("No product with that address");
  }
}
