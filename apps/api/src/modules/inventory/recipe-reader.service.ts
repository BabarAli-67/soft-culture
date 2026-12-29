import { Injectable } from "@nestjs/common";
import { type MaterialFacts, type StockLine, type StockNeed, needsOf } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { UNIT_FROM_DB, amountOf } from "../catalogue/admin/catalogue.support.js";

type Db = Prisma.TransactionClient;

/** One line of an order, as far as the store room is concerned. */
export interface LineToExpand {
  productId: string;
  qty: number;
  optionIds: readonly string[];
}

/**
 * Turns order lines into the list of materials they use: the drink's own recipe
 * plus whatever each chosen add-on changes, times how many were ordered.
 *
 * The answer is written onto the order at the moment it is placed, so editing a
 * recipe next week can never change what last week's order used or earned.
 */
@Injectable()
export class RecipeReader {
  constructor(private readonly prisma: PrismaService) {}

  /** One list of needs per line, in the order the lines came in. */
  async expand(branchId: string, lines: readonly LineToExpand[], client?: Db): Promise<StockNeed[][]> {
    if (lines.length === 0) return [];
    const db = client ?? this.prisma;
    const productIds = [...new Set(lines.map((line) => line.productId))];
    const optionIds = [...new Set(lines.flatMap((line) => line.optionIds))];

    const [recipes, deltas] = await Promise.all([
      db.recipeItem.findMany({ where: { branchId, productId: { in: productIds } }, select: { productId: true, materialId: true, amount: true } }),
      optionIds.length === 0
        ? Promise.resolve([])
        : db.addOnRecipeDelta.findMany({ where: { branchId, optionId: { in: optionIds } }, select: { optionId: true, materialId: true, amount: true } }),
    ]);

    const facts = await this.facts(
      db,
      branchId,
      [...recipes, ...deltas].map((row) => row.materialId),
    );

    const byProduct = new Map<string, { materialId: string; amount: number }[]>();
    for (const row of recipes) {
      const parts = byProduct.get(row.productId) ?? [];
      parts.push({ materialId: row.materialId, amount: amountOf(row.amount) });
      byProduct.set(row.productId, parts);
    }
    const byOption = new Map<string, { materialId: string; amount: number }[]>();
    for (const row of deltas) {
      const parts = byOption.get(row.optionId) ?? [];
      parts.push({ materialId: row.materialId, amount: amountOf(row.amount) });
      byOption.set(row.optionId, parts);
    }

    return lines.map((line) => {
      const ask: StockLine = {
        qty: line.qty,
        recipe: byProduct.get(line.productId) ?? [],
        options: line.optionIds.map((id) => byOption.get(id) ?? []),
      };
      return needsOf(ask, facts);
    });
  }

  /** What one of each drink needs, for the sold-out rule. Products with no recipe come back empty. */
  async perOne(branchId: string, productIds: readonly string[]): Promise<Map<string, StockNeed[]>> {
    const lines = productIds.map((productId) => ({ productId, qty: 1, optionIds: [] }));
    const expanded = await this.expand(branchId, lines);
    return new Map(productIds.map((id, index) => [id, expanded[index] ?? []]));
  }

  private async facts(db: Db, branchId: string, materialIds: readonly string[]): Promise<Map<string, MaterialFacts>> {
    const ids = [...new Set(materialIds)];
    if (ids.length === 0) return new Map();
    const rows = await db.rawMaterial.findMany({
      where: { branchId, id: { in: ids } },
      select: { id: true, name: true, unit: true, costPerUnitPaisa: true },
    });
    return new Map(rows.map((row) => [row.id, { name: row.name, unit: UNIT_FROM_DB[row.unit], costPerUnitPaisa: Number(row.costPerUnitPaisa) }]));
  }
}
