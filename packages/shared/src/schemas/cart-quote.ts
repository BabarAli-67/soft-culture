import { z } from "zod";
import { MAX_QTY_PER_LINE } from "../pricing.js";
import { coordinatesSchema, idSchema, paisaSchema, phoneSchema } from "./common.js";
import { couponCodeSchema, couponTriedSchema } from "./coupons.js";

/** POST /v1/cart/quote */

export const MAX_CART_LINES = 50;
export const MAX_NOTE_LENGTH = 140;

export const cartLineSchema = z.object({
  productId: idSchema,
  optionIds: z.array(idSchema).refine((ids) => new Set(ids).size === ids.length, "The same option is listed twice"),
  qty: z.int().min(1).max(MAX_QTY_PER_LINE),
  note: z.string().trim().max(MAX_NOTE_LENGTH).optional(),
  /** What the customer last saw, only to report changes. The server never charges it. */
  seenUnitPricePaisa: paisaSchema.optional(),
});

export const cartLinesSchema = z.array(cartLineSchema).min(1).max(MAX_CART_LINES);

export const cartQuoteRequestSchema = z.object({
  lines: cartLinesSchema,
  fulfilment: z.discriminatedUnion("type", [
    z.object({ type: z.literal("DELIVERY"), ...coordinatesSchema.shape }),
    z.object({ type: z.literal("PICKUP") }),
    // Priced like PICKUP — no delivery fee, no address — but tracked as dine-in.
    z.object({ type: z.literal("DINE_IN") }),
  ]),
  /** A discount code the customer has typed, if any. */
  couponCode: couponCodeSchema.optional(),
  /** Their phone, when they have given it: the per-customer limit counts by phone. */
  phone: phoneSchema.optional(),
  /** Spend a loyalty reward on this quote; the server checks the balance. */
  redeemLoyalty: z.boolean().optional(),
  /** Spend one cup from an active CUPS subscription. */
  spendCup: z.boolean().optional(),
  /** Apply a gift card code + PIN; the server checks the PIN. */
  giftCard: z.object({ code: z.string(), pin: z.string() }).optional(),
});

export const cartQuoteResponseSchema = z.object({
  lines: z.array(
    z.object({
      productId: idSchema,
      name: z.string(),
      options: z.array(z.object({ id: idSchema, name: z.string(), pricePaisa: paisaSchema })),
      unitPricePaisa: paisaSchema,
      qty: z.int().min(1),
      note: z.string().optional(),
      lineTotalPaisa: paisaSchema,
    }),
  ),
  subtotalPaisa: paisaSchema,
  discountPaisa: paisaSchema,
  deliveryFeePaisa: paisaSchema,
  taxPaisa: paisaSchema,
  totalPaisa: paisaSchema,
  /** Paisa taken off by the loyalty reward on this quote; zero when no reward applies. */
  loyaltyDiscountPaisa: paisaSchema.optional(),
  /** Paisa taken off by a subscription cup on this quote. */
  subscriptionCupDiscountPaisa: paisaSchema.optional(),
  /** Paisa taken off by a gift card on this quote. */
  giftCardAppliedPaisa: paisaSchema.optional(),
  /** Lines whose price differs from what the customer saw. `line` is the index in `lines`. */
  changes: z.array(z.object({ line: z.int().nonnegative(), fromPaisa: paisaSchema, toPaisa: paisaSchema })),
  /** What became of the code they typed. Absent when they typed none. */
  coupon: couponTriedSchema.optional(),
});

export type CartLine = z.infer<typeof cartLineSchema>;
export type CartQuoteRequest = z.infer<typeof cartQuoteRequestSchema>;
export type CartQuoteResponse = z.infer<typeof cartQuoteResponseSchema>;
