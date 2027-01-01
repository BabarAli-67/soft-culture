import { z } from "zod";
import { ORDER_STATUSES, ORDER_TYPES, PAYMENT_METHODS, PAYMENT_STATUSES } from "../order-state.js";
import { coordinatesSchema, orderCodeSchema, paisaSchema, phoneSchema, timestampSchema } from "./common.js";

/** GET /v1/orders/options: what the checkout may offer. */
export const checkoutOptionsResponseSchema = z.object({
  /** Only the methods that are switched on and can be paid with today. */
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)),
  /** Cash is refused above `capPaisa`. With `codeRequired`, the phone is checked first. */
  cash: z.object({ capPaisa: paisaSchema, codeRequired: z.boolean() }),
  /** Null while the shop has no map position, and so cannot deliver. */
  delivery: z.object({ center: coordinatesSchema, maxRadiusKm: z.number().positive() }).nullable(),
  /** How many tables the shop has for dine-in. Zero turns dine-in off. */
  tableCount: z.int().min(0).default(0),
});

/** POST /v1/orders/:code/receipt. The phone proves the order is theirs, and stays out of the address. */
export const orderReceiptRequestSchema = z.object({ phone: phoneSchema });

/** Leaves out the name, phone and address: a receipt gets shown to others. */
export const orderReceiptResponseSchema = z.object({
  code: orderCodeSchema,
  type: z.enum(ORDER_TYPES),
  status: z.enum(ORDER_STATUSES),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  /** One plain sentence about the last payment that did not work. */
  declineMessage: z.string().optional(),
  createdAt: timestampSchema,
  items: z.array(
    z.object({
      name: z.string(),
      options: z.array(z.string()),
      note: z.string().optional(),
      qty: z.int().min(1),
      lineTotalPaisa: paisaSchema,
    }),
  ),
  subtotalPaisa: paisaSchema,
  discountPaisa: paisaSchema,
  deliveryFeePaisa: paisaSchema,
  taxPaisa: paisaSchema,
  totalPaisa: paisaSchema,
});

export type CheckoutOptionsResponse = z.infer<typeof checkoutOptionsResponseSchema>;
export type OrderReceiptRequest = z.output<typeof orderReceiptRequestSchema>;
export type OrderReceiptResponse = z.infer<typeof orderReceiptResponseSchema>;
