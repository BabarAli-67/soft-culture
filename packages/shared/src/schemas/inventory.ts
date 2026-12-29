import { z } from "zod";
import { DEDUCTION_TRIGGERS, STOCK_MOVES } from "../stock.js";
import { amountProblem, amountReason, BASE_UNITS, type BaseUnit } from "../units.js";
import { idSchema, paisaSchema, timestampSchema } from "./common.js";

/** Everything under /v1/admin/inventory. */

const note = z.string().trim().max(500).nullable().default(null);

/** An amount in a material's own unit: the reason it is wrong, or null when it is fine. */
function wrongAmount(amount: number, unit: BaseUnit) {
  const problem = amountProblem(amount, unit);
  if (problem === null) return null;
  return { code: "custom" as const, path: ["amount"], message: amountReason(problem, unit), input: amount };
}

/** What staff send to move stock by hand. The unit is given so a wrong one is refused. */
const byHand = z.object({
  materialId: idSchema,
  unit: z.enum(BASE_UNITS),
  amount: z.number(),
  note,
});

/** Stock arriving. Always a plus, and it may carry what this delivery actually cost. */
export const restockSchema = byHand
  .extend({
    amount: z.number().positive(),
    /** What one unit cost this time. Left out, the material's usual cost is used. */
    unitCostPaisa: paisaSchema.nullable().default(null),
    vendor: z.string().trim().max(120).nullable().default(null),
  })
  .check((context) => {
    const wrong = wrongAmount(context.value.amount, context.value.unit);
    if (wrong) context.issues.push(wrong);
  });

/** Stock thrown away: spilled, burnt, out of date. Always a minus. */
export const wastageSchema = byHand
  .extend({ amount: z.number().positive(), note: z.string().trim().min(1).max(500) })
  .check((context) => {
    const wrong = wrongAmount(context.value.amount, context.value.unit);
    if (wrong) context.issues.push(wrong);
  });

/** A count that did not match. May be a plus or a minus, and always says why. */
export const correctionSchema = byHand
  .extend({ amount: z.number(), note: z.string().trim().min(1).max(500) })
  .check((context) => {
    const { amount, unit } = context.value;
    if (amount === 0) context.issues.push({ code: "custom", path: ["amount"], message: "A correction of nothing changes nothing.", input: amount });
    const wrong = wrongAmount(amount, unit);
    if (wrong) context.issues.push(wrong);
  });

export const stockRowSchema = z.object({
  materialId: idSchema,
  name: z.string(),
  unit: z.enum(BASE_UNITS),
  onHand: z.number(),
  lowStockAt: z.number(),
  costPerUnitPaisa: z.int().nonnegative(),
  /** What the stock on hand is worth, in whole paisa. Never below zero. */
  valuePaisa: z.int(),
  supplier: z.string().nullable(),
  /** Set while this material is below its warning level and nobody has restocked it. */
  alertSince: timestampSchema.nullable(),
  /** How many drinks use it. */
  usedIn: z.int().nonnegative(),
});

export const stockListSchema = z.object({
  rows: z.array(stockRowSchema),
  /** How many materials are below their warning level right now. */
  lowCount: z.int().nonnegative(),
  /** What the whole store room is worth. */
  valuePaisa: z.int(),
});

export const movementSchema = z.object({
  id: idSchema,
  materialId: idSchema,
  materialName: z.string(),
  unit: z.enum(BASE_UNITS),
  move: z.enum(STOCK_MOVES),
  /** Signed, in the material's own unit. A minus took stock away. */
  amount: z.number(),
  unitCostPaisa: z.int().nonnegative(),
  /** What the stock was after this row. */
  onHandAfter: z.number(),
  orderCode: z.string().nullable(),
  itemName: z.string().nullable(),
  by: z.string().nullable(),
  note: z.string().nullable(),
  at: timestampSchema,
});

export const movementsSchema = z.object({
  rows: z.array(movementSchema),
  /** Pass this back as `before` to see the page after it. Null at the end. */
  nextBefore: timestampSchema.nullable(),
});

export const movementsQuerySchema = z.object({
  materialId: idSchema.optional(),
  move: z.enum(STOCK_MOVES).optional(),
  before: timestampSchema.optional(),
  take: z.coerce.number().int().min(1).max(200).default(50),
});

/** The answer to a by-hand move: where the material stands now. */
export const stockMoveResultSchema = z.object({
  materialId: idSchema,
  onHand: z.number(),
  /** Set when this move raised the low-stock warning, or cleared it. */
  alert: z.enum(["RAISED", "CLEARED"]).nullable(),
  /** Set when a restock left a draft expense behind. */
  expenseId: idSchema.nullable(),
});

/** One line of the check that the ledger and the amount on hand agree. */
export const reconcileRowSchema = z.object({
  materialId: idSchema,
  name: z.string(),
  unit: z.enum(BASE_UNITS),
  onHand: z.number(),
  ledger: z.number(),
  agrees: z.boolean(),
});

export const reconcileSchema = z.object({
  rows: z.array(reconcileRowSchema),
  allAgree: z.boolean(),
});

export const deductionSettingsSchema = z.object({
  deductionTrigger: z.enum(DEDUCTION_TRIGGERS),
  /** Kept back on top of one serving before a drink is called sold out. */
  stockReservePercent: z.int().min(0).max(100),
});

export type Restock = z.infer<typeof restockSchema>;
export type Wastage = z.infer<typeof wastageSchema>;
export type Correction = z.infer<typeof correctionSchema>;
export type StockRow = z.infer<typeof stockRowSchema>;
export type StockList = z.infer<typeof stockListSchema>;
export type Movement = z.infer<typeof movementSchema>;
export type Movements = z.infer<typeof movementsSchema>;
export type StockMoveResult = z.infer<typeof stockMoveResultSchema>;
export type Reconcile = z.infer<typeof reconcileSchema>;
export type DeductionSettings = z.infer<typeof deductionSettingsSchema>;
