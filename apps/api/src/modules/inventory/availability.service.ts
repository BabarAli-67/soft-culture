import { Injectable } from "@nestjs/common";
import { soldOut } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { amountOf } from "../catalogue/admin/catalogue.support.js";
import { RecipeReader } from "./recipe-reader.service.js";

/**
 * Which drinks the store room cannot make right now.
 *
 * A drink is sold out when any material it needs is down to less than one serving
 * plus the reserve the shop keeps back. A drink with no recipe is never sold out
 * this way: nothing is known about what it uses, so nobody should guess.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recipes: RecipeReader,
  ) {}

  /** The ids of the drinks that cannot be made, out of the ones asked about. */
  async soldOut(branchId: string, productIds: readonly string[]): Promise<Set<string>> {
    if (productIds.length === 0) return new Set();
    const needs = await this.recipes.perOne(branchId, productIds);
    const wanted = [...new Set([...needs.values()].flat().map((need) => need.materialId))];
    if (wanted.length === 0) return new Set();

    const [materials, settings] = await Promise.all([
      this.prisma.rawMaterial.findMany({ where: { branchId, id: { in: wanted } }, select: { id: true, onHand: true } }),
      this.prisma.shopSettings.findUnique({ where: { branchId }, select: { stockReservePercent: true } }),
    ]);
    const onHand = new Map(materials.map((material) => [material.id, amountOf(material.onHand)]));
    const reserve = settings?.stockReservePercent ?? 0;

    const out = new Set<string>();
    for (const [productId, parts] of needs) {
      if (soldOut(parts, onHand, reserve)) out.add(productId);
    }
    return out;
  }
}
