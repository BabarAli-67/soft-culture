import { z } from "zod";
import {
  ORDER_STATUSES,
  ORDER_TYPES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from "../order-state.js";
import { orderCodeSchema, paisaSchema, timestampSchema } from "./common.js";

/** The staff orders screen: GET/POST /v1/admin/orders . */

/** The most rows one page of the table may hold. */
export const ADMIN_ORDER_MAX_PAGE_SIZE = 100;

export const adminOrderListQuerySchema = z.object({
  /** Order code, phone number or customer name. Trimmed; an empty box means no search. */
  q: z.string().trim().max(60).optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  type: z.enum(ORDER_TYPES).optional(),
  /** Both ends are inclusive and are read as Karachi days by the server. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(ADMIN_ORDER_MAX_PAGE_SIZE).default(25),
});

/** A line on the orders table. The table renders one row per item, so names
 *  and quantities travel with the row; the drawer still fetches full detail. */
export const adminOrderRowItemSchema = z.object({
  name: z.string(),
  qty: z.int().min(1),
});

export const adminOrderRowSchema = z.object({
  code: orderCodeSchema,
  type: z.enum(ORDER_TYPES),
  status: z.enum(ORDER_STATUSES),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  totalPaisa: paisaSchema,
  customerName: z.string(),
  /** Last four digits only. The whole number is on the drawer, for the staff who may open it. */
  phoneTail: z.string().length(4),
  riderName: z.string().nullable(),
  /** The table the customer is sitting at, for DINE_IN. Null for other types. */
  tableNumber: z.int().positive().nullable(),
  itemCount: z.int().min(0),
  /** One entry per line on the order, in kitchen order. */
  items: z.array(adminOrderRowItemSchema),
  placedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  /** Send this back in If-Match to act on the order. */
  version: z.int().min(1),
});

export const adminOrderListResponseSchema = z.object({
  rows: z.array(adminOrderRowSchema),
  page: z.int().min(1),
  pageSize: z.int().min(1),
  /** How many orders match the search, not how many are on this page. */
  total: z.int().min(0),
  totalPages: z.int().min(0),
});

export const adminOrderItemSchema = z.object({
  name: z.string(),
  qty: z.int().min(1),
  unitPricePaisa: paisaSchema,
  lineTotalPaisa: paisaSchema,
  addOns: z.array(z.object({ name: z.string(), pricePaisa: paisaSchema })),
  note: z.string().nullable(),
});

export const adminOrderHistorySchema = z.object({
  from: z.enum(ORDER_STATUSES).nullable(),
  to: z.enum(ORDER_STATUSES),
  at: timestampSchema,
  /** The staff member's name, "system" when the server did it. */
  by: z.string(),
  reason: z.string().nullable(),
});

export const adminOrderPaymentSchema = z.object({
  provider: z.enum(PAYMENT_METHODS),
  status: z.enum(PAYMENT_STATUSES),
  amountPaisa: paisaSchema,
  reference: z.string().nullable(),
  at: timestampSchema,
});

export const adminOrderDetailSchema = adminOrderRowSchema.extend({
  /** In E.164. Only staff who may open an order ever see it. */
  phone: z.string(),
  notes: z.string().nullable(),
  scheduledFor: timestampSchema.nullable(),
  /** As the customer typed it, with the point they picked on the map. Null for a pickup. */
  address: z.object({ text: z.string(), lat: z.number().nullable(), lng: z.number().nullable() }).nullable(),
  distanceKm: z.number().nullable(),
  subtotalPaisa: paisaSchema,
  discountPaisa: paisaSchema,
  deliveryFeePaisa: paisaSchema,
  taxPaisa: paisaSchema,
  items: z.array(adminOrderItemSchema),
  payments: z.array(adminOrderPaymentSchema),
  history: z.array(adminOrderHistorySchema),
  /** Where this order may go next, for this order's type. The buttons the signed-in person may press are worked out from their own rights. */
  nextStatuses: z.array(z.enum(ORDER_STATUSES)),
});

/** Why a move was forced or an order was cancelled or refunded. Long enough to be a real sentence. */
export const orderReasonSchema = z.string().trim().min(5).max(280);

export const riderNameSchema = z.string().trim().min(2).max(60);

export const adminOrderStatusRequestSchema = z.object({ to: z.enum(ORDER_STATUSES) });
export const adminOrderOverrideRequestSchema = z.object({ to: z.enum(ORDER_STATUSES), reason: orderReasonSchema });
export const adminOrderReasonRequestSchema = z.object({ reason: orderReasonSchema });
export const adminOrderRiderRequestSchema = z.object({ riderName: riderNameSchema });

/** Every action answers with the order as it now stands, so the screen never guesses. */
export const adminOrderActionResponseSchema = z.object({ order: adminOrderDetailSchema });

export type AdminOrderListQuery = z.infer<typeof adminOrderListQuerySchema>;
export type AdminOrderRow = z.infer<typeof adminOrderRowSchema>;
export type AdminOrderListResponse = z.infer<typeof adminOrderListResponseSchema>;
export type AdminOrderItem = z.infer<typeof adminOrderItemSchema>;
export type AdminOrderHistory = z.infer<typeof adminOrderHistorySchema>;
export type AdminOrderPayment = z.infer<typeof adminOrderPaymentSchema>;
export type AdminOrderDetail = z.infer<typeof adminOrderDetailSchema>;
export type AdminOrderStatusRequest = z.infer<typeof adminOrderStatusRequestSchema>;
export type AdminOrderOverrideRequest = z.infer<typeof adminOrderOverrideRequestSchema>;
export type AdminOrderReasonRequest = z.infer<typeof adminOrderReasonRequestSchema>;
export type AdminOrderRiderRequest = z.infer<typeof adminOrderRiderRequestSchema>;
export type AdminOrderActionResponse = z.infer<typeof adminOrderActionResponseSchema>;
