import { Injectable, Logger } from "@nestjs/common";
import { type StockNeed, shouldDeduct, shouldReverse } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { StockTaskKind } from "../../generated/prisma/enums.js";
import { Clock } from "../shop/clock.js";
import type { MoveAsk } from "./stock.service.js";
import { StockService } from "./stock.service.js";

type Db = Prisma.TransactionClient;

/** How many order lines one sweep will look at. */
const BATCH = 50;
/** A failed task waits this long before another go. */
const RETRY_MS = 30_000;

export interface TaskResult {
  /** How many ledger rows this run wrote. Zero when the work was already done. */
  written: number;
  /** Why nothing was written, when that is worth knowing. */
  skipped?: string;
}

/**
 * Takes stock off for an order, and puts it back when the sale goes away.
 *
 * Nothing here reads a recipe: it reads the list of materials written onto the
 * order line when the order was placed. A recipe edited since then cannot change
 * what an old order took out, nor what it earned.
 */
@Injectable()
export class DeductionService {
  private readonly logger = new Logger(DeductionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly clock: Clock,
  ) {}

  /** Puts an order in the queue. Asking twice adds nothing: the pair is unique. */
  async queue(
    branchId: string,
    orderId: string,
    kind: StockTaskKind,
    db?: Db,
  ): Promise<void> {
    const client = db ?? this.prisma;
    await client.stockTask.createMany({
      data: [{ branchId, orderId, kind, runAfter: this.clock.now() }],
      skipDuplicates: true,
    });
  }

  /**
   * Does one order's worth of work, in a single transaction. Safe to call again at
   * any time: the ledger's own guard means the second run writes nothing (AC-4.6-2).
   */
  async run(orderId: string, kind: StockTaskKind): Promise<TaskResult> {
    return this.prisma.$transaction(
      async (db) => {
        const order = await db.order.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            branchId: true,
            code: true,
            status: true,
            deductionTrigger: true,
            items: {
              select: { id: true, nameSnapshot: true, materialsSnapshot: true },
              orderBy: { id: "asc" },
            },
          },
        });
        if (!order) return { written: 0, skipped: "the order is gone" };

        const asks =
          kind === "DEDUCT"
            ? this.toTakeOff(order)
            : await this.toPutBack(db, order.id);
        if (typeof asks === "string") return { written: 0, skipped: asks };
        if (asks.length === 0)
          return { written: 0, skipped: "nothing to move" };

        const done = await this.stock.apply(db, order.branchId, asks);
        const written = done.filter((row) => row.movementId !== null).length;
        if (written > 0) {
          const what = kind === "DEDUCT" ? "came off for" : "went back for";
          this.logger.log(`${written} materials ${what} ${order.code}`);
        }
        return { written };
      },
      // A lunchtime rush can have many of these waiting on the same materials.
      // Waiting a while beats dropping an order's deduction on the floor.
      { maxWait: 30_000, timeout: 30_000 },
    );
  }

  /** What an order takes off the shelf, read from its own snapshot. */
  private toTakeOff(order: {
    status: string;
    code: string;
    deductionTrigger: string | null;
    items: {
      id: string;
      nameSnapshot: string;
      materialsSnapshot: Prisma.JsonValue;
    }[];
  }): MoveAsk[] | string {
    // Written when the order was placed. An order from before this card has none,
    // and is left alone rather than guessed at.
    const trigger = order.deductionTrigger;
    if (trigger !== "ON_COMPLETED" && trigger !== "ON_PREPARING")
      return "this order was placed before stock was counted";
    if (!shouldDeduct(trigger, order.status))
      return `the order is only ${order.status.toLowerCase()}`;

    const asks: MoveAsk[] = [];
    for (const item of order.items) {
      const needs = this.needsOn(item.materialsSnapshot);
      if (needs.length === 0) {
        this.logger.warn(
          `"${item.nameSnapshot}" on ${order.code} has no recipe, so nothing came off for it`,
        );
        continue;
      }
      for (const need of needs) {
        asks.push({
          materialId: need.materialId,
          move: "SALE",
          amount: -need.amount,
          unitCostPaisa: need.costPerUnitPaisa,
          orderItemId: item.id,
          note: null,
        });
      }
    }
    return asks;
  }

  /** What goes back on the shelf: the mirror of every sale row this order wrote. */
  private async toPutBack(
    db: Db,
    orderId: string,
  ): Promise<MoveAsk[] | string> {
    const order = await db.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });
    if (!order) return "the order is gone";
    if (!shouldReverse(order.status))
      return "the order was not cancelled or refunded";

    const sales = await db.stockMovement.findMany({
      where: { move: "SALE", orderItem: { orderId } },
      select: {
        materialId: true,
        amount: true,
        unitCostPaisa: true,
        orderItemId: true,
      },
      orderBy: { materialId: "asc" },
    });
    if (sales.length === 0) return "nothing came off this order";

    return sales.map((sale) => ({
      materialId: sale.materialId,
      move: "SALE_REVERSAL" as const,
      amount: -Number(sale.amount.toString()),
      unitCostPaisa: Number(sale.unitCostPaisa),
      orderItemId: sale.orderItemId,
      note: "The sale was undone",
    }));
  }

  /** The snapshot as it was written. Anything else is treated as no recipe at all. */
  private needsOn(snapshot: Prisma.JsonValue): StockNeed[] {
    if (!Array.isArray(snapshot)) return [];
    const needs: StockNeed[] = [];
    for (const entry of snapshot) {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry))
        continue;
      const row = entry as Record<string, unknown>;
      if (typeof row.materialId !== "string" || typeof row.amount !== "number")
        continue;
      needs.push({
        materialId: row.materialId,
        name: typeof row.name === "string" ? row.name : "",
        unit:
          row.unit === "g" || row.unit === "ml" || row.unit === "pcs"
            ? row.unit
            : "g",
        perOne: typeof row.perOne === "number" ? row.perOne : row.amount,
        amount: row.amount,
        costPerUnitPaisa:
          typeof row.costPerUnitPaisa === "number" ? row.costPerUnitPaisa : 0,
        costPaisa: typeof row.costPaisa === "number" ? row.costPaisa : 0,
      });
    }
    return needs;
  }

  /**
   * Looks for orders that have reached the moment their stock should move and have
   * no task yet, and adds them. This is the safety net: if the process stopped
   * between an order being finished and its task being written, the next sweep
   * finds it, so nothing is ever quietly missed.
   */
  async sweep(): Promise<number> {
    const now = this.clock.now();
    const ready = await this.prisma.order.findMany({
      where: {
        OR: [
          {
            deductionTrigger: "ON_COMPLETED",
            status: { in: ["DELIVERED", "PICKED_UP"] },
          },
          {
            deductionTrigger: "ON_PREPARING",
            status: {
              in: [
                "PREPARING",
                "READY",
                "OUT_FOR_DELIVERY",
                "DELIVERED",
                "PICKED_UP",
              ],
            },
          },
        ],
        stockTasks: { none: { kind: "DEDUCT" } },
      },
      select: { id: true, branchId: true },
      take: BATCH,
    });
    const undone = await this.prisma.order.findMany({
      where: {
        status: { in: ["CANCELLED", "REFUNDED"] },
        AND: [
          { stockTasks: { some: { kind: "DEDUCT", doneAt: { not: null } } } },
          { stockTasks: { none: { kind: "REVERSE" } } },
        ],
      },
      select: { id: true, branchId: true },
      take: BATCH,
    });

    const rows = [
      ...ready.map((order) => ({
        branchId: order.branchId,
        orderId: order.id,
        kind: "DEDUCT" as const,
        runAfter: now,
      })),
      ...undone.map((order) => ({
        branchId: order.branchId,
        orderId: order.id,
        kind: "REVERSE" as const,
        runAfter: now,
      })),
    ];
    if (rows.length === 0) return 0;
    const { count } = await this.prisma.stockTask.createMany({
      data: rows,
      skipDuplicates: true,
    });
    return count;
  }

  /** Works through what is waiting. Returns how many tasks it finished. */
  async drain(): Promise<number> {
    const now = this.clock.now();
    const waiting = await this.prisma.stockTask.findMany({
      where: { doneAt: null, runAfter: { lte: now } },
      select: { id: true, orderId: true, kind: true, attempts: true },
      orderBy: { runAfter: "asc" },
      take: BATCH,
    });

    let finished = 0;
    for (const task of waiting) {
      try {
        const { skipped } = await this.run(task.orderId, task.kind);
        await this.prisma.stockTask.update({
          where: { id: task.id },
          data: {
            doneAt: this.clock.now(),
            attempts: { increment: 1 },
            lastError: skipped ?? null,
          },
        });
        finished += 1;
      } catch (error) {
        // Left in the queue. The next round tries again, and the ledger's guard
        // means a half-finished run cannot double-count on the second go.
        const message =
          `${(error as Error).name}: ${(error as Error).message}`.slice(0, 500);
        await this.prisma.stockTask.update({
          where: { id: task.id },
          data: {
            attempts: { increment: 1 },
            runAfter: new Date(this.clock.now().getTime() + RETRY_MS),
            lastError: message,
          },
        });
        this.logger.error(
          `Stock for order ${task.orderId} did not move: ${message}`,
        );
      }
    }
    return finished;
  }
}
