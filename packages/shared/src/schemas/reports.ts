import { z } from "zod";
import { RANGES } from "../reporting.js";
import { ORDER_STATUSES } from "../order-state.js";
import { BASE_UNITS } from "../units.js";
import { idSchema, paisaSchema, timestampSchema } from "./common.js";

/** Everything under /v1/admin/reports. */

const plainDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected a date like 2026-12-28");
const signedPaisa = z.int();

export const rangeQuerySchema = z.object({
  range: z.enum(RANGES).default("today"),
  from: plainDate.optional(),
  to: plainDate.optional(),
});

/** One figure, with the same figure for the stretch before it. */
export const comparedSchema = z.object({
  now: signedPaisa,
  before: signedPaisa,
  /** How much it moved, as a percentage. Null when there was nothing before. */
  changePercent: z.number().nullable(),
});

export const salesCardsSchema = z.object({
  todayPaisa: paisaSchema,
  last7Paisa: paisaSchema,
  last30Paisa: paisaSchema,
  allTimePaisa: paisaSchema,
});

export const countsSchema = z.object({
  /** Fresh orders that have not been accepted yet (PLACED, PENDING_PAYMENT). */
  incoming: z.int().nonnegative(),
  /** In the kitchen or on the road (PREPARING, READY, OUT_FOR_DELIVERY). */
  inProgress: z.int().nonnegative(),
  /** Placed and not yet finished or cancelled: incoming + inProgress. */
  pending: z.int().nonnegative(),
  completed: z.int().nonnegative(),
  cancelled: z.int().nonnegative(),
  refunded: z.int().nonnegative(),
  /** Takings divided by the orders that count, in whole paisa. */
  averageOrderPaisa: paisaSchema,
});

/** Split of takings by how the shop got paid. */
export const takingsSplitSchema = z.object({
  /** Cash at the counter or on delivery. */
  cashPaisa: paisaSchema,
  /** JazzCash, EasyPaisa, card — every non-cash method totalled. */
  onlinePaisa: paisaSchema,
  /** What has been given back. Not subtracted from the two above, so both rows keep their raw totals. */
  refundsPaisa: paisaSchema,
});

/** One bar of the chart: a day, what it took, and what the same day before took. */
export const chartPointSchema = z.object({
  day: plainDate,
  takingsPaisa: paisaSchema,
  beforePaisa: paisaSchema,
  orders: z.int().nonnegative(),
});

export const topSellerSchema = z.object({
  productId: idSchema,
  name: z.string(),
  qty: z.int().nonnegative(),
  revenuePaisa: paisaSchema,
  /** What those drinks cost to make, from the materials saved on each order line. */
  costPaisa: paisaSchema,
  profitPaisa: signedPaisa,
  /** Profit as a share of revenue, to one decimal place. Null when nothing sold. */
  marginPercent: z.number().nullable(),
});

export const recentOrderSchema = z.object({
  code: z.string(),
  status: z.enum(ORDER_STATUSES),
  customer: z.string(),
  totalPaisa: paisaSchema,
  placedAt: timestampSchema.nullable(),
});

export const lowStockRowSchema = z.object({
  materialId: idSchema,
  name: z.string(),
  unit: z.enum(BASE_UNITS),
  onHand: z.number(),
  lowStockAt: z.number(),
  since: timestampSchema,
});

export const dashboardSchema = z.object({
  /** The days the figures cover, both ends included, in the shop's own timezone. */
  from: plainDate,
  to: plainDate,
  timezone: z.string(),
  sales: salesCardsSchema,
  /** Takings in the chosen range, against the same length of time before it. */
  takings: comparedSchema,
  orders: comparedSchema,
  counts: countsSchema,
  takingsSplit: takingsSplitSchema,
  chart: z.array(chartPointSchema),
  topSellers: z.array(topSellerSchema),
  recentOrders: z.array(recentOrderSchema),
  lowStock: z.array(lowStockRowSchema),
  /** Bills due soon and bills already late, newest worry first. */
  money: z.object({
    dueSoon: z.int().nonnegative(),
    overdue: z.int().nonnegative(),
    /** What those late bills come to, so the size of it is plain. */
    overduePaisa: paisaSchema,
    /** The few worth naming on the dashboard itself. */
    worries: z.array(
      z.object({
        id: idSchema,
        kind: z.enum(["DUE_SOON", "OVERDUE"]),
        body: z.string(),
        onDay: plainDate,
      }),
    ),
  }),
});

export type RangeQuery = z.infer<typeof rangeQuerySchema>;
export type Compared = z.infer<typeof comparedSchema>;
export type ChartPoint = z.infer<typeof chartPointSchema>;
export type TopSeller = z.infer<typeof topSellerSchema>;
export type RecentOrder = z.infer<typeof recentOrderSchema>;
export type LowStockRow = z.infer<typeof lowStockRowSchema>;
export type Dashboard = z.infer<typeof dashboardSchema>;
