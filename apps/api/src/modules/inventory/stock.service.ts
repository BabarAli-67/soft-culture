import { Injectable, Logger } from "@nestjs/common";
import { type BaseUnit, amountProblem, amountReason, runningLow, type StockMove, tidyAmount } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { UNIT_FROM_DB, amountOf } from "../catalogue/admin/catalogue.support.js";
import { Clock } from "../shop/clock.js";
import { ArchivedMaterialException, BadAmountException, NoSuchMaterialException, WrongUnitException } from "./stock.problems.js";

type Db = Prisma.TransactionClient;

/** One change to ask the ledger for. The amount is signed: a minus takes stock away. */
export interface MoveAsk {
  materialId: string;
  move: StockMove;
  amount: number;
  /** Left out, the material's own cost is used. */
  unitCostPaisa?: number;
  orderItemId?: string | null;
  actorId?: string | null;
  note?: string | null;
}

/** What one asked-for change ended up doing. */
export interface MoveDone {
  materialId: string;
  /** Null when this change was already in the ledger and was therefore skipped. */
  movementId: string | null;
  onHand: number;
  alert: "RAISED" | "CLEARED" | null;
  unitCostPaisa: number;
}

/** A material as the ledger needs to know it, read under a lock. */
interface Locked {
  id: string;
  name: string;
  unit: BaseUnit;
  onHand: number;
  lowStockAt: number;
  costPerUnitPaisa: number;
  isArchived: boolean;
}

/**
 * The one place stock ever changes. Every change is a new row in the ledger and a
 * matching update to the amount on hand, inside the same transaction, so the two
 * can never disagree (AC-4.6-5).
 *
 * Locks are taken on the materials in id order before anything is written, which is
 * what lets a hundred orders land at once without losing an update (AC-4.6-3), and
 * which keeps two transactions from deadlocking on the same pair of materials.
 */
@Injectable()
export class StockService {
  private readonly logger = new Logger(StockService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** The same work in a transaction of its own, for a single change by hand. */
  async applyAlone(branchId: string, asks: readonly MoveAsk[]): Promise<MoveDone[]> {
    return this.prisma.$transaction(async (db) => this.apply(db, branchId, asks));
  }

  /**
   * Writes the changes. Must be called inside a transaction. A change the ledger
   * already holds for the same order line, material and kind is skipped rather than
   * written twice, so running the job again changes nothing (AC-4.6-2).
   */
  async apply(db: Db, branchId: string, asks: readonly MoveAsk[]): Promise<MoveDone[]> {
    if (asks.length === 0) return [];
    const materials = await this.lock(db, branchId, [...new Set(asks.map((ask) => ask.materialId))]);
    const already = await this.alreadyThere(db, asks);
    const at = this.clock.now();

    const done: MoveDone[] = [];
    for (const ask of asks) {
      const material = materials.get(ask.materialId);
      if (!material) throw new NoSuchMaterialException();
      const amount = tidyAmount(ask.amount, material.unit);
      if (amount === 0) continue;

      if (already.has(this.guard(ask))) {
        done.push({ materialId: material.id, movementId: null, onHand: material.onHand, alert: null, unitCostPaisa: material.costPerUnitPaisa });
        continue;
      }

      const unitCostPaisa = ask.unitCostPaisa ?? material.costPerUnitPaisa;
      const was = material.onHand;
      const onHand = tidyAmount(was + amount, material.unit);

      const movement = await db.stockMovement.create({
        data: {
          branchId,
          materialId: material.id,
          move: ask.move,
          amount,
          unitCostPaisa,
          onHandAfter: onHand,
          orderItemId: ask.orderItemId ?? null,
          actorId: ask.actorId ?? null,
          note: ask.note ?? null,
          at,
        },
        select: { id: true },
      });
      await db.rawMaterial.update({ where: { id: material.id }, data: { onHand } });
      // The rest of this call sees the new figure.
      material.onHand = onHand;

      const alert = await this.watchLevel(db, branchId, material, was, onHand, at);
      done.push({ materialId: material.id, movementId: movement.id, onHand, alert, unitCostPaisa });
    }
    return done;
  }

  /**
   * Raises the low-stock warning the first time a material falls to its level, and
   * clears it once stock is back above it. A partial unique index in the database
   * allows only one open warning per material, so a hundred more orders cannot raise
   * a hundred more warnings (AC-4.6-4).
   */
  private async watchLevel(db: Db, branchId: string, material: Locked, was: number, onHand: number, at: Date): Promise<"RAISED" | "CLEARED" | null> {
    const low = runningLow(onHand, material.lowStockAt);
    if (low && !runningLow(was, material.lowStockAt)) {
      // createMany skips the row when a warning is already open, which is what the
      // index says; two transactions crossing the level together give one warning.
      const { count } = await db.stockAlert.createMany({
        data: [{ branchId, materialId: material.id, onHand, lowStockAt: material.lowStockAt, raisedAt: at }],
        skipDuplicates: true,
      });
      if (count > 0) this.logger.warn(`${material.name} is down to ${onHand} and needs restocking`);
      return count > 0 ? "RAISED" : null;
    }
    if (!low) {
      const { count } = await db.stockAlert.updateMany({ where: { materialId: material.id, clearedAt: null }, data: { clearedAt: at } });
      return count > 0 ? "CLEARED" : null;
    }
    return null;
  }

  /**
   * Reads the materials and holds them until the transaction ends. In id order,
   * always, so two transactions wanting the same two materials cannot each hold
   * what the other is waiting for.
   */
  private async lock(db: Db, branchId: string, ids: readonly string[]): Promise<Map<string, Locked>> {
    const wanted = [...ids].sort();
    const rows = await db.$queryRaw<
      { id: string; name: string; unit: "G" | "ML" | "PCS"; onHand: string; lowStockAt: string; costPerUnitPaisa: bigint; isArchived: boolean }[]
    >`
      SELECT "id", "name", "unit", "onHand"::text, "lowStockAt"::text, "costPerUnitPaisa", "isArchived"
      FROM "raw_materials"
      WHERE "branchId" = ${branchId}::uuid AND "id" = ANY(${wanted}::uuid[])
      ORDER BY "id"
      FOR UPDATE
    `;
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          name: row.name,
          unit: UNIT_FROM_DB[row.unit],
          onHand: Number(row.onHand),
          lowStockAt: Number(row.lowStockAt),
          costPerUnitPaisa: Number(row.costPerUnitPaisa),
          isArchived: row.isArchived,
        },
      ]),
    );
  }

  /** The changes this call asks for that the ledger already holds. */
  private async alreadyThere(db: Db, asks: readonly MoveAsk[]): Promise<Set<string>> {
    const guarded = asks.filter((ask) => ask.orderItemId);
    if (guarded.length === 0) return new Set();
    const rows = await db.stockMovement.findMany({
      where: { OR: guarded.map((ask) => ({ orderItemId: ask.orderItemId, materialId: ask.materialId, move: ask.move })) },
      select: { orderItemId: true, materialId: true, move: true },
    });
    return new Set(rows.map((row) => `${row.orderItemId ?? ""}|${row.materialId}|${row.move}`));
  }

  private guard(ask: MoveAsk): string {
    return `${ask.orderItemId ?? ""}|${ask.materialId}|${ask.move}`;
  }

  /**
   * Reads a material for a change by hand, and refuses the ones that cannot take
   * one: unknown, put away, the wrong unit, or an amount that unit cannot hold.
   */
  async checked(branchId: string, materialId: string, unit: BaseUnit, amount: number): Promise<{ name: string; unit: BaseUnit; costPerUnitPaisa: number }> {
    const row = await this.prisma.rawMaterial.findFirst({
      where: { branchId, id: materialId },
      select: { name: true, unit: true, isArchived: true, costPerUnitPaisa: true },
    });
    if (!row) throw new NoSuchMaterialException();
    const its = UNIT_FROM_DB[row.unit];
    if (its !== unit) throw new WrongUnitException(its, unit);
    if (row.isArchived) throw new ArchivedMaterialException(row.name);
    const problem = amountProblem(amount, its);
    if (problem !== null) throw new BadAmountException(amountReason(problem, its));
    return { name: row.name, unit: its, costPerUnitPaisa: Number(row.costPerUnitPaisa) };
  }

  /** What the ledger adds up to for every material, against what the shelf says. */
  async reconcile(branchId: string) {
    const materials = await this.prisma.rawMaterial.findMany({
      where: { branchId },
      select: { id: true, name: true, unit: true, onHand: true },
      orderBy: { name: "asc" },
    });
    const sums = await this.prisma.stockMovement.groupBy({ by: ["materialId"], where: { branchId }, _sum: { amount: true } });
    const ledgerOf = new Map(sums.map((row) => [row.materialId, row._sum.amount === null ? 0 : amountOf(row._sum.amount)]));
    const rows = materials.map((material) => {
      const unit = UNIT_FROM_DB[material.unit];
      const onHand = amountOf(material.onHand);
      const ledger = tidyAmount(ledgerOf.get(material.id) ?? 0, unit);
      return { materialId: material.id, name: material.name, unit, onHand, ledger, agrees: onHand === ledger };
    });
    return { rows, allAgree: rows.every((row) => row.agrees) };
  }
}
