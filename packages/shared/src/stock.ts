/**
 * What one order line takes out of the store room, and the rules the stock ledger
 * keeps. 5: the ledger is only ever added to, and the amount on hand
 * is whatever the ledger adds up to.
 */

import { type BaseUnit, lineCostPaisa, tidyAmount } from "./units.js";

/** Why stock moved. A sale takes away; a restock puts back. */
export const STOCK_MOVES = ["SALE", "SALE_REVERSAL", "RESTOCK", "WASTAGE", "ADJUSTMENT"] as const;
export type StockMove = (typeof STOCK_MOVES)[number];

/** The ones a sale writes by itself. Staff may only write the others. */
export const AUTOMATIC_MOVES: readonly StockMove[] = ["SALE", "SALE_REVERSAL"];

export const MOVE_WORDS: Record<StockMove, string> = {
  SALE: "Sold",
  SALE_REVERSAL: "Sale undone",
  RESTOCK: "Restocked",
  WASTAGE: "Wasted",
  ADJUSTMENT: "Corrected",
};

/** When stock comes off: as the order is finished, or as the barista starts it. */
export const DEDUCTION_TRIGGERS = ["ON_COMPLETED", "ON_PREPARING"] as const;
export type DeductionTrigger = (typeof DEDUCTION_TRIGGERS)[number];

export const TRIGGER_WORDS: Record<DeductionTrigger, string> = {
  ON_COMPLETED: "when the order is finished",
  ON_PREPARING: "when the barista starts making it",
};

/** One material inside a recipe or an add-on, in that material's own unit. */
export interface StockPart {
  materialId: string;
  amount: number;
}

/** What one drink on an order needs: its recipe, what the chosen add-ons change, and how many. */
export interface StockLine {
  qty: number;
  recipe: readonly StockPart[];
  /** One list per chosen add-on. An amount may be negative: oat milk takes the regular milk back out. */
  options: readonly (readonly StockPart[])[];
}

/** A material as the snapshot remembers it, so a later edit cannot rewrite history. */
export interface StockNeed {
  materialId: string;
  name: string;
  unit: BaseUnit;
  /** For one drink, after the add-ons have had their say. */
  perOne: number;
  /** For the whole line: `perOne` times the quantity. */
  amount: number;
  costPerUnitPaisa: number;
  /** What this much of it costs, rounded up to whole paisa. */
  costPaisa: number;
}

export interface MaterialFacts {
  name: string;
  unit: BaseUnit;
  costPerUnitPaisa: number;
}

/**
 * Adds a recipe to what the chosen add-ons change, multiplies by the quantity, and
 * returns one entry per material in a fixed order (by id), so the same line always
 * produces the same list. A material the add-ons cancel out exactly is left out.
 */
export function needsOf(line: StockLine, facts: ReadonlyMap<string, MaterialFacts>): StockNeed[] {
  const perOne = new Map<string, number>();
  for (const part of [...line.recipe, ...line.options.flat()]) {
    perOne.set(part.materialId, (perOne.get(part.materialId) ?? 0) + part.amount);
  }

  const needs: StockNeed[] = [];
  for (const materialId of [...perOne.keys()].sort()) {
    const about = facts.get(materialId);
    if (!about) continue;
    const one = tidyAmount(perOne.get(materialId) ?? 0, about.unit);
    if (one === 0) continue;
    const amount = tidyAmount(one * line.qty, about.unit);
    if (amount === 0) continue;
    needs.push({
      materialId,
      name: about.name,
      unit: about.unit,
      perOne: one,
      amount,
      costPerUnitPaisa: about.costPerUnitPaisa,
      costPaisa: lineCostPaisa(amount, about.costPerUnitPaisa),
    });
  }
  return needs;
}

/** What the whole line costs to make, in whole paisa. */
export function needsCostPaisa(needs: readonly StockNeed[]): number {
  return needs.reduce((total, need) => total + (need.amount < 0 ? -need.costPaisa : need.costPaisa), 0);
}

/**
 * A drink is sold out when any material it needs is down to less than one serving
 * plus the reserve the shop keeps back. A drink with no recipe is never sold out
 * by this rule: nothing is known about what it uses.
 */
export function soldOut(needs: readonly { materialId: string; perOne: number }[], onHand: ReadonlyMap<string, number>, reservePercent: number): boolean {
  const keep = 1 + Math.max(0, reservePercent) / 100;
  return needs.some((need) => {
    if (need.perOne <= 0) return false;
    return (onHand.get(need.materialId) ?? 0) < need.perOne * keep;
  });
}

/** Whether the amount on hand has just fallen to the level the shop asked to be warned at. */
export function runningLow(onHand: number, lowStockAt: number): boolean {
  return onHand <= lowStockAt;
}

/** What the ledger says the amount on hand should be. Every row counts, whatever its kind. */
export function ledgerTotal(amounts: readonly number[], unit: BaseUnit): number {
  return tidyAmount(
    amounts.reduce((total, amount) => total + amount, 0),
    unit,
  );
}

/* ------------------------------------------------------- when stock moves */

/** The drink was handed over: the shop has used what it used. */
export const HANDED_OVER = ["DELIVERED", "PICKED_UP"] as const;

/** The sale went away again, so whatever came off goes back on. */
export const SALE_UNDONE = ["CANCELLED", "REFUNDED"] as const;

/** Whether an order at this status should have had its stock taken off by now. */
export function shouldDeduct(trigger: DeductionTrigger, status: string): boolean {
  if ((HANDED_OVER as readonly string[]).includes(status)) return true;
  if (trigger === "ON_COMPLETED") return false;
  // On preparing, everything from the moment the barista starts counts as started.
  return ["PREPARING", "READY", "OUT_FOR_DELIVERY"].includes(status);
}

/** Whether an order at this status should have its stock put back. */
export function shouldReverse(status: string): boolean {
  return (SALE_UNDONE as readonly string[]).includes(status);
}
