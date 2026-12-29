import { Injectable } from "@nestjs/common";
import type {
  AddOnGroupWrite,
  AddOnOptionWrite,
  AdminAddOnGroup,
  AdminCategory,
  AdminProductDetail,
  AdminProductList,
  AdminProductQuery,
  AdminProductRow,
  CategoryWrite,
  ProductWrite,
} from "@sc/shared";
import { PrismaService } from "../../../database/prisma.service.js";
import type { Prisma } from "../../../generated/prisma/client.js";
import { AuditService } from "../../audit/audit.service.js";
import type { AccessClaims } from "../../auth/tokens.service.js";
import { CatalogueEvents } from "../catalogue.events.js";
import { MissingException, NameTakenException, StillInUseException } from "./catalogue.problems.js";
import { assertFresh, slugify } from "./catalogue.support.js";

type CategoryRow = Prisma.CategoryGetPayload<{ include: { _count: { select: { products: true } } } }>;
type ProductRow = Prisma.ProductGetPayload<{ include: { category: { select: { name: true } } } }>;
type GroupRow = Prisma.AddOnGroupGetPayload<{ include: { options: true; _count: { select: { products: true } } } }>;

/** Who did it and from where, carried into the audit log. */
export interface Hand {
  staff: AccessClaims;
  ip: string | null;
}

@Injectable()
export class AdminCatalogueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: CatalogueEvents,
  ) {}

  /* ------------------------------------------------------------- branches */

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (branch === null) throw new MissingException("branch");
    return branch.id;
  }

  /** Says the catalogue moved, which refreshes the shop website. */
  private changed(branchId: string): void {
    this.events.emit("catalogue.changed", { branchId });
  }

  /* ----------------------------------------------------------- categories */

  async categories(branch: string, archived: boolean): Promise<{ categories: AdminCategory[] }> {
    const branchId = await this.branchId(branch);
    const rows = await this.prisma.category.findMany({
      where: { branchId, ...(archived ? {} : { isArchived: false }) },
      include: { _count: { select: { products: true } } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return { categories: rows.map(describeCategory) };
  }

  async addCategory(branch: string, body: CategoryWrite, hand: Hand): Promise<AdminCategory> {
    const branchId = await this.branchId(branch);
    const slug = body.slug ?? slugify(body.name);
    await this.freeCategorySlug(branchId, slug, null);

    const row = await this.prisma.category.create({
      data: {
        branchId,
        slug,
        name: body.name,
        sortOrder: body.sortOrder ?? (await this.nextCategoryOrder(branchId)),
        isVisible: body.isVisible ?? true,
      },
      include: { _count: { select: { products: true } } },
    });

    await this.audit.record({ actorId: hand.staff.userId, action: "catalogue.category_added", entity: "category", entityId: row.id, after: { slug, name: row.name }, ip: hand.ip });
    this.changed(branchId);
    return describeCategory(row);
  }

  async editCategory(branch: string, id: string, body: CategoryWrite, seen: number, hand: Hand): Promise<AdminCategory> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.category.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("category");
    assertFresh("category", seen, before.version);

    const slug = body.slug ?? before.slug;
    if (slug !== before.slug) await this.freeCategorySlug(branchId, slug, id);

    const row = await this.prisma.category.update({
      where: { id },
      data: {
        slug,
        name: body.name,
        sortOrder: body.sortOrder ?? before.sortOrder,
        isVisible: body.isVisible ?? before.isVisible,
        version: { increment: 1 },
      },
      include: { _count: { select: { products: true } } },
    });

    await this.audit.record({
      actorId: hand.staff.userId,
      action: "catalogue.category_edited",
      entity: "category",
      entityId: id,
      before: { slug: before.slug, name: before.name, isVisible: before.isVisible },
      after: { slug: row.slug, name: row.name, isVisible: row.isVisible },
      ip: hand.ip,
    });
    this.changed(branchId);
    return describeCategory(row);
  }

  /** Nothing is ever deleted. A category with drinks still in it cannot be put away. */
  async archiveCategory(branch: string, id: string, archived: boolean, seen: number, hand: Hand): Promise<AdminCategory> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.category.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("category");
    assertFresh("category", seen, before.version);

    if (archived) {
      const living = await this.prisma.product.count({ where: { branchId, categoryId: id, isArchived: false } });
      if (living > 0) throw new StillInUseException(`Move or archive the ${living} drink${living === 1 ? "" : "s"} in this category first`, { products: living });
    }

    const row = await this.prisma.category.update({
      where: { id },
      data: { isArchived: archived, version: { increment: 1 } },
      include: { _count: { select: { products: true } } },
    });

    await this.audit.record({ actorId: hand.staff.userId, action: archived ? "catalogue.category_archived" : "catalogue.category_restored", entity: "category", entityId: id, ip: hand.ip });
    this.changed(branchId);
    return describeCategory(row);
  }

  private async nextCategoryOrder(branchId: string): Promise<number> {
    const last = await this.prisma.category.findFirst({ where: { branchId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
    return (last?.sortOrder ?? -1) + 1;
  }

  private async freeCategorySlug(branchId: string, slug: string, exceptId: string | null): Promise<void> {
    const clash = await this.prisma.category.findFirst({ where: { branchId, slug, ...(exceptId === null ? {} : { id: { not: exceptId } }) }, select: { id: true } });
    if (clash !== null) throw new NameTakenException("slug", slug);
  }

  /* ------------------------------------------------------------- products */

  async products(branch: string, query: AdminProductQuery): Promise<AdminProductList> {
    const branchId = await this.branchId(branch);
    const where: Prisma.ProductWhereInput = {
      branchId,
      ...(query.archived === "hide" ? { isArchived: false } : query.archived === "only" ? { isArchived: true } : {}),
      ...(query.categoryId === undefined ? {} : { categoryId: query.categoryId }),
      ...(query.q === undefined || query.q === ""
        ? {}
        : { OR: [{ name: { contains: query.q, mode: "insensitive" } }, { slug: { contains: query.q.toLowerCase() } }] }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({ where, include: { category: { select: { name: true } } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
      this.prisma.product.count({ where }),
    ]);
    return { products: rows.map(describeProduct), total };
  }

  async product(branch: string, id: string): Promise<AdminProductDetail> {
    const branchId = await this.branchId(branch);
    const row = await this.prisma.product.findFirst({
      where: { branchId, id },
      include: { category: { select: { name: true } }, addOnGroups: { orderBy: { sortOrder: "asc" }, select: { groupId: true } } },
    });
    if (row === null) throw new MissingException("drink");
    return { ...describeProduct(row), description: row.description, tags: row.tags, previousSlugs: row.previousSlugs, groupIds: row.addOnGroups.map((link) => link.groupId) };
  }

  async addProduct(branch: string, body: ProductWrite, hand: Hand): Promise<AdminProductDetail> {
    const branchId = await this.branchId(branch);
    const slug = body.slug ?? slugify(body.name);
    await this.freeProductSlug(branchId, slug, null);
    await this.assertCategoryLives(branchId, body.categoryId);
    await this.assertGroupsLive(branchId, body.groupIds ?? []);

    const made = await this.prisma.product.create({
      data: {
        branchId,
        categoryId: body.categoryId,
        slug,
        name: body.name,
        description: body.description,
        basePricePaisa: BigInt(body.basePricePaisa),
        tags: body.tags,
        temperature: body.temperature,
        caffeine: body.caffeine,
        imageUrl: body.imageUrl,
        sortOrder: body.sortOrder ?? 0,
        isFeatured: body.isFeatured ?? false,
        isAvailable: body.isAvailable ?? true,
        needsReview: body.needsReview ?? false,
        addOnGroups: { create: (body.groupIds ?? []).map((groupId, sortOrder) => ({ branchId, groupId, sortOrder })) },
      },
      select: { id: true },
    });

    await this.audit.record({ actorId: hand.staff.userId, action: "catalogue.product_added", entity: "product", entityId: made.id, after: { slug, name: body.name, basePricePaisa: body.basePricePaisa }, ip: hand.ip });
    this.changed(branchId);
    return this.product(branch, made.id);
  }

  async editProduct(branch: string, id: string, body: ProductWrite, seen: number, hand: Hand): Promise<AdminProductDetail> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.product.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("drink");
    assertFresh("drink", seen, before.version);

    const slug = body.slug ?? before.slug;
    if (slug !== before.slug) await this.freeProductSlug(branchId, slug, id);
    if (body.categoryId !== before.categoryId) await this.assertCategoryLives(branchId, body.categoryId);
    const groupIds = body.groupIds;
    if (groupIds !== undefined) await this.assertGroupsLive(branchId, groupIds);

    // The old address is kept, so a link somebody saved last year still works.
    const previousSlugs = slug === before.slug ? before.previousSlugs : [...new Set([...before.previousSlugs, before.slug])];

    await this.prisma.$transaction(async (tx) => {
      if (groupIds !== undefined) {
        await tx.productAddOnGroup.deleteMany({ where: { productId: id } });
        await tx.productAddOnGroup.createMany({ data: groupIds.map((groupId, sortOrder) => ({ branchId, productId: id, groupId, sortOrder })) });
      }
      await tx.product.update({
        where: { id },
        data: {
          categoryId: body.categoryId,
          slug,
          previousSlugs,
          name: body.name,
          description: body.description,
          basePricePaisa: BigInt(body.basePricePaisa),
          tags: body.tags,
          temperature: body.temperature,
          caffeine: body.caffeine,
          imageUrl: body.imageUrl,
          sortOrder: body.sortOrder ?? before.sortOrder,
          isFeatured: body.isFeatured ?? before.isFeatured,
          isAvailable: body.isAvailable ?? before.isAvailable,
          needsReview: body.needsReview ?? before.needsReview,
          version: { increment: 1 },
        },
      });
    });

    await this.audit.record({
      actorId: hand.staff.userId,
      action: "catalogue.product_edited",
      entity: "product",
      entityId: id,
      before: { slug: before.slug, basePricePaisa: Number(before.basePricePaisa), isAvailable: before.isAvailable },
      after: { slug, basePricePaisa: body.basePricePaisa, isAvailable: body.isAvailable ?? before.isAvailable },
      ip: hand.ip,
    });
    this.changed(branchId);
    return this.product(branch, id);
  }

  /** Off the menu, but still there: every past order that names it still reads. */
  async archiveProduct(branch: string, id: string, archived: boolean, seen: number, hand: Hand): Promise<AdminProductDetail> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.product.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("drink");
    assertFresh("drink", seen, before.version);
    if (!archived && (await this.prisma.category.findFirst({ where: { branchId, id: before.categoryId, isArchived: true } })) !== null) {
      throw new StillInUseException("Bring its category back first");
    }

    await this.prisma.product.update({ where: { id }, data: { isArchived: archived, version: { increment: 1 } } });
    await this.audit.record({ actorId: hand.staff.userId, action: archived ? "catalogue.product_archived" : "catalogue.product_restored", entity: "product", entityId: id, ip: hand.ip });
    this.changed(branchId);
    return this.product(branch, id);
  }

  private async freeProductSlug(branchId: string, slug: string, exceptId: string | null): Promise<void> {
    const clash = await this.prisma.product.findFirst({ where: { branchId, slug, ...(exceptId === null ? {} : { id: { not: exceptId } }) }, select: { id: true } });
    if (clash !== null) throw new NameTakenException("slug", slug);
  }

  private async assertCategoryLives(branchId: string, categoryId: string): Promise<void> {
    const category = await this.prisma.category.findFirst({ where: { branchId, id: categoryId }, select: { isArchived: true } });
    if (category === null) throw new MissingException("category");
    if (category.isArchived) throw new StillInUseException("That category is archived, so nothing new can go in it");
  }

  private async assertGroupsLive(branchId: string, groupIds: readonly string[]): Promise<void> {
    if (groupIds.length === 0) return;
    const found = await this.prisma.addOnGroup.findMany({ where: { branchId, id: { in: [...groupIds] }, isArchived: false }, select: { id: true } });
    if (found.length !== new Set(groupIds).size) throw new MissingException("add-on group");
  }

  /* -------------------------------------------------------------- add-ons */

  async addOnGroups(branch: string, archived: boolean): Promise<{ groups: AdminAddOnGroup[] }> {
    const branchId = await this.branchId(branch);
    const rows = await this.prisma.addOnGroup.findMany({
      where: { branchId, ...(archived ? {} : { isArchived: false }) },
      include: { options: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }, _count: { select: { products: true } } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return { groups: rows.map(describeGroup) };
  }

  async addGroup(branch: string, body: AddOnGroupWrite, hand: Hand): Promise<AdminAddOnGroup> {
    const branchId = await this.branchId(branch);
    const row = await this.prisma.addOnGroup.create({
      data: { branchId, name: body.name, type: body.type, min: body.min, max: body.max, required: body.required, sortOrder: body.sortOrder ?? 0 },
      include: { options: true, _count: { select: { products: true } } },
    });
    await this.audit.record({ actorId: hand.staff.userId, action: "catalogue.group_added", entity: "add_on_group", entityId: row.id, after: { name: row.name, type: row.type }, ip: hand.ip });
    this.changed(branchId);
    return describeGroup(row);
  }

  async editGroup(branch: string, id: string, body: AddOnGroupWrite, seen: number, hand: Hand): Promise<AdminAddOnGroup> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.addOnGroup.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("add-on group");
    assertFresh("add-on group", seen, before.version);

    const row = await this.prisma.addOnGroup.update({
      where: { id },
      data: { name: body.name, type: body.type, min: body.min, max: body.max, required: body.required, sortOrder: body.sortOrder ?? before.sortOrder, version: { increment: 1 } },
      include: { options: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }, _count: { select: { products: true } } },
    });
    await this.audit.record({ actorId: hand.staff.userId, action: "catalogue.group_edited", entity: "add_on_group", entityId: id, before: { name: before.name, min: before.min, max: before.max }, after: { name: row.name, min: row.min, max: row.max }, ip: hand.ip });
    this.changed(branchId);
    return describeGroup(row);
  }

  async archiveGroup(branch: string, id: string, archived: boolean, seen: number, hand: Hand): Promise<AdminAddOnGroup> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.addOnGroup.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("add-on group");
    assertFresh("add-on group", seen, before.version);

    if (archived) {
      const living = await this.prisma.productAddOnGroup.count({ where: { branchId, groupId: id, product: { isArchived: false } } });
      if (living > 0) throw new StillInUseException(`${living} drink${living === 1 ? " still offers" : "s still offer"} this group`, { products: living });
    }

    const row = await this.prisma.addOnGroup.update({
      where: { id },
      data: { isArchived: archived, version: { increment: 1 } },
      include: { options: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }, _count: { select: { products: true } } },
    });
    await this.audit.record({ actorId: hand.staff.userId, action: archived ? "catalogue.group_archived" : "catalogue.group_restored", entity: "add_on_group", entityId: id, ip: hand.ip });
    this.changed(branchId);
    return describeGroup(row);
  }

  async addOption(branch: string, groupId: string, body: AddOnOptionWrite, hand: Hand): Promise<AdminAddOnGroup> {
    const branchId = await this.branchId(branch);
    const group = await this.prisma.addOnGroup.findFirst({ where: { branchId, id: groupId }, select: { isArchived: true } });
    if (group === null) throw new MissingException("add-on group");
    if (group.isArchived) throw new StillInUseException("That group is archived, so nothing new can go in it");

    const made = await this.prisma.addOnOption.create({
      data: { branchId, groupId, name: body.name, pricePaisa: BigInt(body.pricePaisa), sortOrder: body.sortOrder ?? 0, isAvailable: body.isAvailable ?? true },
      select: { id: true },
    });
    await this.audit.record({ actorId: hand.staff.userId, action: "catalogue.option_added", entity: "add_on_option", entityId: made.id, after: { name: body.name, pricePaisa: body.pricePaisa }, ip: hand.ip });
    this.changed(branchId);
    return this.oneGroup(branchId, groupId);
  }

  async editOption(branch: string, id: string, body: AddOnOptionWrite, hand: Hand): Promise<AdminAddOnGroup> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.addOnOption.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("add-on");
    await this.prisma.addOnOption.update({
      where: { id },
      data: { name: body.name, pricePaisa: BigInt(body.pricePaisa), sortOrder: body.sortOrder ?? before.sortOrder, isAvailable: body.isAvailable ?? before.isAvailable },
    });
    await this.audit.record({ actorId: hand.staff.userId, action: "catalogue.option_edited", entity: "add_on_option", entityId: id, before: { name: before.name, pricePaisa: Number(before.pricePaisa) }, after: { name: body.name, pricePaisa: body.pricePaisa }, ip: hand.ip });
    this.changed(branchId);
    return this.oneGroup(branchId, before.groupId);
  }

  async archiveOption(branch: string, id: string, archived: boolean, hand: Hand): Promise<AdminAddOnGroup> {
    const branchId = await this.branchId(branch);
    const before = await this.prisma.addOnOption.findFirst({ where: { branchId, id } });
    if (before === null) throw new MissingException("add-on");
    await this.prisma.addOnOption.update({ where: { id }, data: { isArchived: archived } });
    await this.audit.record({ actorId: hand.staff.userId, action: archived ? "catalogue.option_archived" : "catalogue.option_restored", entity: "add_on_option", entityId: id, ip: hand.ip });
    this.changed(branchId);
    return this.oneGroup(branchId, before.groupId);
  }

  private async oneGroup(branchId: string, groupId: string): Promise<AdminAddOnGroup> {
    const row = await this.prisma.addOnGroup.findFirst({
      where: { branchId, id: groupId },
      include: { options: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }, _count: { select: { products: true } } },
    });
    if (row === null) throw new MissingException("add-on group");
    return describeGroup(row);
  }
}

/* ------------------------------------------------------------- describers */

function describeCategory(row: CategoryRow): AdminCategory {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    sortOrder: row.sortOrder,
    isVisible: row.isVisible,
    isArchived: row.isArchived,
    version: row.version,
    productCount: row._count.products,
  };
}

function describeProduct(row: ProductRow): AdminProductRow {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    basePricePaisa: Number(row.basePricePaisa),
    temperature: row.temperature,
    caffeine: row.caffeine,
    isAvailable: row.isAvailable,
    isFeatured: row.isFeatured,
    isArchived: row.isArchived,
    needsReview: row.needsReview,
    imageUrl: row.imageUrl,
    sortOrder: row.sortOrder,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function describeGroup(row: GroupRow): AdminAddOnGroup {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    min: row.min,
    max: row.max,
    required: row.required,
    sortOrder: row.sortOrder,
    isArchived: row.isArchived,
    version: row.version,
    productCount: row._count.products,
    options: row.options.map((option) => ({
      id: option.id,
      name: option.name,
      pricePaisa: Number(option.pricePaisa),
      sortOrder: option.sortOrder,
      isAvailable: option.isAvailable,
      isArchived: option.isArchived,
    })),
  };
}
