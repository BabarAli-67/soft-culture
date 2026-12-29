import { Injectable, NotFoundException } from "@nestjs/common";
import {
  type Correction,
  type DeductionSettings,
  type Movement,
  type Movements,
  type Reconcile,
  type Restock,
  type StockList,
  type StockMoveResult,
  type StockMove,
  tidyAmount,
  type Wastage,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { AuditService } from "../audit/audit.service.js";
import { UNIT_FROM_DB, amountOf } from "../catalogue/admin/catalogue.support.js";
import { CatalogueEvents } from "../catalogue/catalogue.events.js";
import { Clock } from "../shop/clock.js";
import { StockService } from "./stock.service.js";

/** Who did it and from where, for the audit trail. */
export interface Hand {
  staff: AccessClaims;
  ip: string;
}

/** What the inventory screens read and write. The ledger itself lives in StockService. */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly catalogue: CatalogueEvents,
  ) {}

  private async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (branch === null) throw new NotFoundException("No such branch");
    return branch.id;
  }

  /* -------------------------------------------------------------- reading */

  /** What is on the shelves, what it is worth, and what is running low. */
  async stockList(branch: string): Promise<StockList> {
    const branchId = await this.branchId(branch);
    const rows = await this.prisma.rawMaterial.findMany({
      where: { branchId, isArchived: false },
      select: {
        id: true,
        name: true,
        unit: true,
        onHand: true,
        lowStockAt: true,
        costPerUnitPaisa: true,
        supplier: true,
        alerts: { where: { clearedAt: null }, select: { raisedAt: true }, take: 1 },
        _count: { select: { recipes: true, addOnParts: true } },
      },
      orderBy: { name: "asc" },
    });

    const list = rows.map((row) => {
      const onHand = amountOf(row.onHand);
      const costPerUnitPaisa = Number(row.costPerUnitPaisa);
      return {
        materialId: row.id,
        name: row.name,
        unit: UNIT_FROM_DB[row.unit],
        onHand,
        lowStockAt: amountOf(row.lowStockAt),
        costPerUnitPaisa,
        // Stock below zero is a warning, not money the shop has.
        valuePaisa: Math.max(0, Math.round(onHand * costPerUnitPaisa)),
        supplier: row.supplier,
        alertSince: row.alerts[0]?.raisedAt.toISOString() ?? null,
        usedIn: row._count.recipes + row._count.addOnParts,
      };
    });

    return {
      rows: list,
      lowCount: list.filter((row) => row.alertSince !== null).length,
      valuePaisa: list.reduce((total, row) => total + row.valuePaisa, 0),
    };
  }

  /** The ledger, newest first, a page at a time. */
  async movements(branch: string, query: { materialId?: string; move?: StockMove; before?: string; take: number }): Promise<Movements> {
    const branchId = await this.branchId(branch);
    const rows = await this.prisma.stockMovement.findMany({
      where: {
        branchId,
        ...(query.materialId ? { materialId: query.materialId } : {}),
        ...(query.move ? { move: query.move } : {}),
        ...(query.before ? { at: { lt: new Date(query.before) } } : {}),
      },
      select: {
        id: true,
        materialId: true,
        move: true,
        amount: true,
        unitCostPaisa: true,
        onHandAfter: true,
        note: true,
        at: true,
        material: { select: { name: true, unit: true } },
        actor: { select: { name: true } },
        orderItem: { select: { nameSnapshot: true, order: { select: { code: true } } } },
      },
      orderBy: { at: "desc" },
      take: query.take + 1,
    });

    const page = rows.slice(0, query.take);
    const describe = (row: (typeof rows)[number]): Movement => ({
      id: row.id,
      materialId: row.materialId,
      materialName: row.material.name,
      unit: UNIT_FROM_DB[row.material.unit],
      move: row.move,
      amount: amountOf(row.amount),
      unitCostPaisa: Number(row.unitCostPaisa),
      onHandAfter: amountOf(row.onHandAfter),
      orderCode: row.orderItem?.order.code ?? null,
      itemName: row.orderItem?.nameSnapshot ?? null,
      by: row.actor?.name ?? null,
      note: row.note,
      at: row.at.toISOString(),
    });

    return {
      rows: page.map(describe),
      nextBefore: rows.length > query.take ? (page.at(-1)?.at.toISOString() ?? null) : null,
    };
  }

  /** Whether the ledger and the shelf still agree, material by material (AC-4.6-5). */
  async reconcile(branch: string): Promise<Reconcile> {
    return this.stock.reconcile(await this.branchId(branch));
  }

  /* -------------------------------------------------------------- writing */

  /** Stock arriving. Also leaves a draft expense behind for the books. */
  async restock(branch: string, body: Restock, hand: Hand): Promise<StockMoveResult> {
    const branchId = await this.branchId(branch);
    const material = await this.stock.checked(branchId, body.materialId, body.unit, body.amount);
    const unitCostPaisa = body.unitCostPaisa ?? material.costPerUnitPaisa;
    const amount = tidyAmount(body.amount, material.unit);
    const now = this.clock.now();

    const { result, expenseId } = await this.prisma.$transaction(async (db) => {
      const [done] = await this.stock.apply(db, branchId, [
        { materialId: body.materialId, move: "RESTOCK", amount, unitCostPaisa, actorId: hand.staff.userId, note: body.note },
      ]);
      if (!done) throw new NotFoundException("No such material");

      // The money side, as a draft for whoever does the books.
      const expense = await db.expense.create({
        data: {
          branchId,
          category: "INVENTORY",
          status: "DRAFT",
          amountPaisa: BigInt(Math.round(amount * unitCostPaisa)),
          vendor: body.vendor,
          note: `${material.name}: ${amount} ${material.unit}`,
          incurredOn: now,
          movementId: done.movementId,
          createdById: hand.staff.userId,
        },
        select: { id: true },
      });
      return { result: done, expenseId: expense.id };
    });

    await this.audit.record({
      actorId: hand.staff.userId,
      action: "inventory.restocked",
      entity: "raw_material",
      entityId: body.materialId,
      after: { amount, unitCostPaisa, vendor: body.vendor, onHand: result.onHand },
      ip: hand.ip,
    });
    // More stock may put a sold-out drink back on the menu.
    this.catalogue.emit("catalogue.changed", { branchId });
    return { materialId: body.materialId, onHand: result.onHand, alert: result.alert, expenseId };
  }

  /** Stock thrown away. Always a minus, and always with a reason. */
  async wastage(branch: string, body: Wastage, hand: Hand): Promise<StockMoveResult> {
    return this.byHand(branch, { ...body, move: "WASTAGE", amount: -Math.abs(body.amount) }, hand, "inventory.wasted");
  }

  /** A count that did not match what the ledger said. May be a plus or a minus. */
  async correction(branch: string, body: Correction, hand: Hand): Promise<StockMoveResult> {
    return this.byHand(branch, { ...body, move: "ADJUSTMENT" }, hand, "inventory.corrected");
  }

  private async byHand(
    branch: string,
    body: { materialId: string; unit: Restock["unit"]; amount: number; note: string | null; move: StockMove },
    hand: Hand,
    action: string,
  ): Promise<StockMoveResult> {
    const branchId = await this.branchId(branch);
    const material = await this.stock.checked(branchId, body.materialId, body.unit, body.amount);
    const amount = tidyAmount(body.amount, material.unit);

    const [done] = await this.stock.applyAlone(branchId, [
      { materialId: body.materialId, move: body.move, amount, actorId: hand.staff.userId, note: body.note },
    ]);
    if (!done) throw new NotFoundException("No such material");

    await this.audit.record({
      actorId: hand.staff.userId,
      action,
      entity: "raw_material",
      entityId: body.materialId,
      after: { amount, onHand: done.onHand, note: body.note },
      ip: hand.ip,
    });
    this.catalogue.emit("catalogue.changed", { branchId });
    return { materialId: body.materialId, onHand: done.onHand, alert: done.alert, expenseId: null };
  }

  /* ------------------------------------------------------------- settings */

  async settings(branch: string): Promise<DeductionSettings> {
    const branchId = await this.branchId(branch);
    const row = await this.prisma.shopSettings.findUnique({ where: { branchId }, select: { deductionTrigger: true, stockReservePercent: true } });
    if (!row) throw new NotFoundException("This branch has no settings yet");
    return { deductionTrigger: row.deductionTrigger, stockReservePercent: row.stockReservePercent };
  }

  /** Changing this never touches an order already placed: each one keeps its own rule. */
  async saveSettings(branch: string, body: DeductionSettings, hand: Hand): Promise<DeductionSettings> {
    const branchId = await this.branchId(branch);
    const before = await this.settings(branch);
    await this.prisma.shopSettings.update({
      where: { branchId },
      data: { deductionTrigger: body.deductionTrigger, stockReservePercent: body.stockReservePercent },
    });
    await this.audit.record({
      actorId: hand.staff.userId,
      action: "inventory.settings_changed",
      entity: "shop_settings",
      entityId: branchId,
      before,
      after: body,
      ip: hand.ip,
    });
    this.catalogue.emit("catalogue.changed", { branchId });
    return body;
  }
}
