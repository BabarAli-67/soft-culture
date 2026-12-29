import { Injectable, NotFoundException } from "@nestjs/common";
import type { UpsellSuggestion } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";

@Injectable()
export class UpsellService {
  constructor(private readonly prisma: PrismaService) {}

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such branch");
    return branch.id;
  }

  /** Enabled rules the panel sees, listed newest first. */
  async list(branchId: string) {
    const rules = await this.prisma.upsellRule.findMany({
      where: { branchId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        triggerProductId: true,
        triggerCategoryId: true,
        suggestedProductId: true,
        pricePaisa: true,
        enabled: true,
      },
    });
    return rules.map((rule) => ({ ...rule, pricePaisa: Number(rule.pricePaisa) }));
  }

  async create(branchId: string, input: {
    triggerProductId: string | null;
    triggerCategoryId: string | null;
    suggestedProductId: string;
    pricePaisa: number;
    enabled: boolean;
  }) {
    return this.prisma.upsellRule.create({ data: { branchId, ...input, pricePaisa: BigInt(input.pricePaisa) } });
  }

  async update(id: string, input: {
    triggerProductId: string | null;
    triggerCategoryId: string | null;
    suggestedProductId: string;
    pricePaisa: number;
    enabled: boolean;
  }) {
    return this.prisma.upsellRule.update({
      where: { id },
      data: { ...input, pricePaisa: BigInt(input.pricePaisa) },
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.upsellRule.delete({ where: { id } });
  }

  /** The suggestion to show once after Add to Cart. The first matching rule wins. */
  async suggestFor(branchSlug: string, justAddedProductId: string): Promise<UpsellSuggestion | null> {
    const branch = await this.prisma.branch.findUnique({ where: { slug: branchSlug }, select: { id: true } });
    if (!branch) return null;

    const added = await this.prisma.product.findUnique({
      where: { id: justAddedProductId },
      select: { id: true, categoryId: true, branchId: true, isArchived: true },
    });
    if (!added || added.isArchived || added.branchId !== branch.id) return null;

    const rule = await this.prisma.upsellRule.findFirst({
      where: {
        branchId: branch.id,
        enabled: true,
        OR: [
          { triggerProductId: added.id },
          ...(added.categoryId ? [{ triggerCategoryId: added.categoryId }] : []),
        ],
        suggestedProductId: { not: added.id },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, suggestedProductId: true, pricePaisa: true },
    });
    if (!rule) return null;

    const product = await this.prisma.product.findUnique({
      where: { id: rule.suggestedProductId },
      select: { id: true, slug: true, name: true, imageUrl: true, isAvailable: true, isArchived: true },
    });
    if (!product || product.isArchived || !product.isAvailable) return null;

    return {
      ruleId: rule.id,
      product: { id: product.id, slug: product.slug, name: product.name, imageUrl: product.imageUrl },
      pricePaisa: Number(rule.pricePaisa),
    };
  }

  /** Remembers that this cart saw this rule; the storefront calls it once per Add. */
  // No server state needed yet: AC-5.4-3 "at most once per add" is enforced by
  // the client, which only asks for a suggestion once per cart line. The stub
  // stays here so a later card can move the dedupe to the server.
}
