import { z } from "zod";
import { PAYMENT_METHODS } from "../order-state.js";
import { RANGES } from "../reporting.js";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_EVERY,
  EXPENSE_STATUSES,
  LAST_MONTH_DAY,
  LEAST_REASON,
  REMINDER_KINDS,
} from "../finance.js";
import { idSchema, paisaSchema, timestampSchema } from "./common.js";

/** Everything under /v1/admin/finance. */

const plainDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected a date like 2026-12-28");
/** Money that can be a minus: a till can be short as well as over. */
const signedPaisa = z.int();
const words = z.string().trim().min(1).max(200);

/* --------------------------------------------------------- the cash count */

export const cashUpSchema = z.object({
  id: idSchema.nullable(),
  onDay: plainDate,
  state: z.enum(["OPEN", "CLOSED"]),
  /** Cash taken on orders that day, worked out from the orders themselves. */
  expectedPaisa: paisaSchema,
  /** How many orders that covers, so the figure can be checked against the list. */
  orders: z.int().nonnegative(),
  countedPaisa: paisaSchema.nullable(),
  differencePaisa: signedPaisa.nullable(),
  reason: z.string().nullable(),
  countedBy: z.string().nullable(),
  countedAt: timestampSchema.nullable(),
});

export const cashUpCloseSchema = z.object({
  onDay: plainDate,
  countedPaisa: paisaSchema,
  /** Needed whenever the count and the takings differ. The server insists. */
  reason: z.string().trim().min(LEAST_REASON).max(300).optional(),
});

export const cashUpListSchema = z.object({ days: z.array(cashUpSchema) });

/* ---------------------------------------------- the payment company's file */

export const RECONCILIATION_OUTCOMES = ["MATCHED", "UNMATCHED", "DISAGREES"] as const;

export const reconciliationRowSchema = z.object({
  id: idSchema,
  providerTxnId: z.string(),
  amountPaisa: signedPaisa,
  providerStatus: z.string(),
  settledOn: plainDate.nullable(),
  outcome: z.enum(RECONCILIATION_OUTCOMES),
  /** The order this landed on, where it found one. */
  orderCode: z.string().nullable(),
  /** What our own records say it was worth, for a row that disagrees. */
  oursPaisa: signedPaisa.nullable(),
  note: z.string().nullable(),
});

export const reconciliationSchema = z.object({
  id: idSchema,
  provider: z.enum(PAYMENT_METHODS),
  filename: z.string(),
  rowCount: z.int().nonnegative(),
  matched: z.int().nonnegative(),
  unmatched: z.int().nonnegative(),
  disagreeing: z.int().nonnegative(),
  uploadedBy: z.string().nullable(),
  createdAt: timestampSchema,
});

export const reconciliationListSchema = z.object({ imports: z.array(reconciliationSchema) });

export const reconciliationDetailSchema = z.object({
  reconciliation: reconciliationSchema,
  /** Only the rows worth looking at: what did not match, and what disagrees. */
  problems: z.array(reconciliationRowSchema),
});

export const reconciliationUploadSchema = z.object({
  provider: z.enum(PAYMENT_METHODS),
  filename: z.string().trim().min(1).max(200),
  /** The file itself, as text. The server reads it, so nothing depends on the laptop. */
  csv: z.string().min(1).max(4_000_000),
});

/* -------------------------------------------------------------- the bills */

export const expenseSchema = z.object({
  id: idSchema,
  category: z.enum(EXPENSE_CATEGORIES),
  /** What it really is today: a bill past its day reads as late. */
  status: z.enum(EXPENSE_STATUSES),
  amountPaisa: paisaSchema,
  vendor: z.string().nullable(),
  note: z.string().nullable(),
  incurredOn: plainDate,
  dueOn: plainDate.nullable(),
  paidOn: plainDate.nullable(),
  receiptUrl: z.string().nullable(),
  /** The repeating rule that made it, where one did. */
  ruleName: z.string().nullable(),
  /** Set when this came from a restock, so stock drafts can be told apart. */
  fromRestock: z.boolean(),
  createdBy: z.string().nullable(),
  createdAt: timestampSchema,
});

export const expenseListSchema = z.object({
  expenses: z.array(expenseSchema),
  /** Where the next page starts, or null at the end. */
  nextBefore: timestampSchema.nullable(),
});

export const expenseQuerySchema = z.object({
  status: z.enum(EXPENSE_STATUSES).optional(),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  before: timestampSchema.optional(),
});

export const expenseWriteSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  amountPaisa: paisaSchema.positive(),
  vendor: words.nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  incurredOn: plainDate,
  dueOn: plainDate.nullable().optional(),
  receiptUrl: z.url().max(600).nullable().optional(),
});

export const expensePaidSchema = z.object({
  /** The day the money actually left. Today unless somebody says otherwise. */
  paidOn: plainDate.optional(),
});

/* ------------------------------------------------- bills that come round */

export const expenseRuleSchema = z.object({
  id: idSchema,
  name: z.string(),
  category: z.enum(EXPENSE_CATEGORIES),
  amountPaisa: paisaSchema,
  vendor: z.string().nullable(),
  every: z.enum(EXPENSE_EVERY),
  dayOf: z.int(),
  startsOn: plainDate,
  endsOn: plainDate.nullable(),
  isActive: z.boolean(),
  /** The last bill this rule made, so it is clear the job is working. */
  lastMadeOn: plainDate.nullable(),
});

export const expenseRuleListSchema = z.object({ rules: z.array(expenseRuleSchema) });

export const expenseRuleWriteSchema = z
  .object({
    name: words,
    category: z.enum(EXPENSE_CATEGORIES),
    amountPaisa: paisaSchema.positive(),
    vendor: words.nullable().optional(),
    every: z.enum(EXPENSE_EVERY),
    dayOf: z.int().min(1).max(LAST_MONTH_DAY),
    startsOn: plainDate,
    endsOn: plainDate.nullable().optional(),
  })
  .refine((rule) => (rule.every === "WEEK" ? rule.dayOf <= 7 : true), {
    message: "A week only has seven days",
    path: ["dayOf"],
  })
  .refine((rule) => (rule.endsOn == null ? true : rule.endsOn >= rule.startsOn), {
    message: "The last day cannot come before the first",
    path: ["endsOn"],
  });

export const expenseRuleActiveSchema = z.object({ isActive: z.boolean() });

/* ---------------------------------------------------------- the reminders */

export const reminderSchema = z.object({
  id: idSchema,
  kind: z.enum(REMINDER_KINDS),
  expenseId: idSchema,
  onDay: plainDate,
  body: z.string(),
  dueOn: plainDate.nullable(),
  amountPaisa: paisaSchema,
  readAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});

export const reminderListSchema = z.object({
  reminders: z.array(reminderSchema),
  /** How many are still unread, for the mark on the dashboard. */
  unread: z.int().nonnegative(),
});

/* ------------------------------------------------------------- the profit */

export const profitSchema = z.object({
  takingsPaisa: signedPaisa,
  costOfDrinksPaisa: signedPaisa,
  expensesPaisa: signedPaisa,
  grossPaisa: signedPaisa,
  netPaisa: signedPaisa,
  marginPercent: z.number().nullable(),
});

export const profitLinesSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  amountPaisa: signedPaisa,
});

export const profitViewSchema = z.object({
  from: plainDate,
  to: plainDate,
  profit: profitSchema,
  /** The same figures for the stretch before, so the change is visible. */
  before: profitSchema,
  /** What the bills were spent on, biggest first. */
  spending: z.array(profitLinesSchema),
  orders: z.int().nonnegative(),
});

export const financeRangeSchema = z.object({
  range: z.enum(RANGES).default("30d"),
  from: plainDate.optional(),
  to: plainDate.optional(),
});

export type CashUp = z.infer<typeof cashUpSchema>;
export type CashUpClose = z.infer<typeof cashUpCloseSchema>;
export type CashUpList = z.infer<typeof cashUpListSchema>;
export type ReconciliationRow = z.infer<typeof reconciliationRowSchema>;
export type Reconciliation = z.infer<typeof reconciliationSchema>;
export type ReconciliationList = z.infer<typeof reconciliationListSchema>;
export type ReconciliationDetail = z.infer<typeof reconciliationDetailSchema>;
export type ReconciliationUpload = z.infer<typeof reconciliationUploadSchema>;
export type Expense = z.infer<typeof expenseSchema>;
export type ExpenseList = z.infer<typeof expenseListSchema>;
export type ExpenseQuery = z.infer<typeof expenseQuerySchema>;
export type ExpenseWrite = z.infer<typeof expenseWriteSchema>;
export type ExpensePaid = z.infer<typeof expensePaidSchema>;
export type ExpenseRule = z.infer<typeof expenseRuleSchema>;
export type ExpenseRuleList = z.infer<typeof expenseRuleListSchema>;
export type ExpenseRuleWrite = z.infer<typeof expenseRuleWriteSchema>;
export type ExpenseRuleActive = z.infer<typeof expenseRuleActiveSchema>;
export type Reminder = z.infer<typeof reminderSchema>;
export type ReminderList = z.infer<typeof reminderListSchema>;
/** `Profit` itself is the one in finance.ts; this is its shape over the wire. */
export type ProfitView = z.infer<typeof profitViewSchema>;
export type FinanceRange = z.infer<typeof financeRangeSchema>;
