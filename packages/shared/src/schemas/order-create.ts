import { z } from "zod";
import { ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from "../order-state.js";
import { cartLinesSchema } from "./cart-quote.js";
import { coordinatesSchema, orderCodeSchema, paisaSchema, phoneSchema } from "./common.js";
import { couponCodeSchema } from "./coupons.js";
import { paymentStepSchema, phoneCodeSchema } from "./payment.js";

/** POST /v1/orders */

/** The Idempotency-Key header: one per checkout attempt, reused when retrying it. */
export const idempotencyKeySchema = z.uuid();

export const orderCreateRequestSchema = z.object({
  contact: z.object({ name: z.string().trim().min(1).max(80), phone: phoneSchema }),
  fulfilment: z.discriminatedUnion("type", [
    z.object({ type: z.literal("DELIVERY"), address: z.string().trim().min(1).max(300), ...coordinatesSchema.shape }),
    z.object({ type: z.literal("PICKUP") }),
    z.object({ type: z.literal("DINE_IN"), tableNumber: z.int().positive().max(999) }),
  ]),
  lines: cartLinesSchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  /** The total on the review screen. If the server's differs, the customer confirms again. */
  reviewedTotalPaisa: paisaSchema,
  /** For cash, when the shop asks for it: the code sent to `contact.phone`. */
  phoneCode: phoneCodeSchema.optional(),
  /** A discount code. The server works the discount out again and claims the use. */
  couponCode: couponCodeSchema.optional(),
  /** Spend a loyalty reward on this order. Signed-in customer only. */
  redeemLoyalty: z.boolean().optional(),
  /** Pick a later slot (UTC ISO). Null or missing = soon as possible. */
  scheduledFor: z.iso.datetime().optional(),
  /** Spend one cup from an active CUPS subscription on this order. */
  spendCup: z.boolean().optional(),
  /** Apply a gift card. The server checks the PIN and the balance. */
  giftCard: z.object({ code: z.string(), pin: z.string() }).optional(),
});

export const orderCreateResponseSchema = z.object({
  code: orderCodeSchema,
  status: z.enum(ORDER_STATUSES),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  totalPaisa: paisaSchema,
  payment: paymentStepSchema,
  /** Signed, good for 30 days: the one-tap reorder link in the WhatsApp receipt. */
  reorderToken: z.string(),
});

/** Before and after parsing differ: the phone comes in as typed and out as E.164. */
export type OrderCreateInput = z.input<typeof orderCreateRequestSchema>;
export type OrderCreateRequest = z.output<typeof orderCreateRequestSchema>;
export type OrderCreateResponse = z.infer<typeof orderCreateResponseSchema>;
