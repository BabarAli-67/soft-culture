import { z } from "zod";
import { coordinatesSchema, idSchema, orderCodeSchema, paisaSchema, phoneSchema } from "./common.js";
import { ORDER_STATUSES, PAYMENT_STATUSES } from "../order-state.js";

/* --------------------------------------------------- sign-in by phone code */

/** Tell the shop a code is wanted on this phone. */
export const customerStartRequestSchema = z.object({ phone: phoneSchema });
export const customerStartResponseSchema = z.object({ validForSeconds: z.int().positive() });

/** Prove the code, name yourself, and the shop lets you in. */
export const customerVerifyRequestSchema = z.object({
  phone: phoneSchema,
  code: z.string().trim().regex(/^\d{6}$/, "A six-digit code"),
  name: z.string().trim().min(1).max(80),
});
const phoneE164OnWireSchema = z.string().regex(/^\+92\d{10}$/);

export const customerMeSchema = z.object({
  customerId: idSchema,
  name: z.string(),
  phoneE164: phoneE164OnWireSchema,
});

/* ------------------------------------------------------ past orders summary */

const CUSTOMER_ORDER_STATUSES = ORDER_STATUSES;
const CUSTOMER_PAYMENT_STATUSES = PAYMENT_STATUSES;

/** One line of the customer's own order history. Plain enough to show on a phone. */
export const customerOrderSummarySchema = z.object({
  code: orderCodeSchema,
  type: z.enum(["PICKUP", "DELIVERY", "DINE_IN"]),
  status: z.enum(CUSTOMER_ORDER_STATUSES),
  paymentStatus: z.enum(CUSTOMER_PAYMENT_STATUSES),
  totalPaisa: paisaSchema,
  placedAt: z.iso.datetime().nullable(),
  itemsPreview: z.array(z.string()).max(5),
});
export const customerOrdersListSchema = z.object({ orders: z.array(customerOrderSummarySchema) });

/* ------------------------------------------------------- saved addresses */

export const addressLabelSchema = z.string().trim().min(1).max(40);
export const addressTextSchema = z.string().trim().min(1).max(300);

export const customerAddressSchema = z.object({
  id: idSchema,
  label: addressLabelSchema,
  text: addressTextSchema,
  ...coordinatesSchema.shape,
});
export const customerAddressesListSchema = z.object({ addresses: z.array(customerAddressSchema) });

export const customerAddressWriteSchema = z.object({
  label: addressLabelSchema,
  text: addressTextSchema,
  ...coordinatesSchema.shape,
});

/* ----------------------------------------------------- order again (reorder) */

/** What the server says about one line when rebuilding an old order at today's prices. */
export const reorderLineSchema = z.object({
  productId: idSchema,
  productSlug: z.string(),
  name: z.string(),
  imageUrl: z.string(),
  optionIds: z.array(idSchema),
  options: z.array(z.object({ id: idSchema, name: z.string(), pricePaisa: paisaSchema })),
  unitPricePaisa: paisaSchema,
  qty: z.int().min(1),
  note: z.string().optional(),
});

/** A line from the old order that cannot be added today, and why. */
export const reorderProblemSchema = z.object({
  reason: z.enum(["GONE", "SOLD_OUT", "OPTION_GONE"]),
  name: z.string(),
  detail: z.string().optional(),
});

export const reorderPlanSchema = z.object({
  code: orderCodeSchema,
  lines: z.array(reorderLineSchema),
  problems: z.array(reorderProblemSchema),
});

export type CustomerStartRequest = z.infer<typeof customerStartRequestSchema>;
export type CustomerStartResponse = z.infer<typeof customerStartResponseSchema>;
export type CustomerVerifyRequest = z.infer<typeof customerVerifyRequestSchema>;
export type CustomerMe = z.infer<typeof customerMeSchema>;
export type CustomerOrderSummary = z.infer<typeof customerOrderSummarySchema>;
export type CustomerOrdersList = z.infer<typeof customerOrdersListSchema>;
export type CustomerAddress = z.infer<typeof customerAddressSchema>;
export type CustomerAddressesList = z.infer<typeof customerAddressesListSchema>;
export type CustomerAddressWrite = z.infer<typeof customerAddressWriteSchema>;
export type ReorderLine = z.infer<typeof reorderLineSchema>;
export type ReorderProblem = z.infer<typeof reorderProblemSchema>;
export type ReorderPlan = z.infer<typeof reorderPlanSchema>;
