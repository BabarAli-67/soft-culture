import { z } from "zod";
import { MAX_QTY_PER_LINE } from "../pricing.js";
import { coordinatesSchema, idSchema, paisaSchema } from "./common.js";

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
  ]),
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
  /** Lines whose price differs from what the customer saw. `line` is the index in `lines`. */
  changes: z.array(z.object({ line: z.int().nonnegative(), fromPaisa: paisaSchema, toPaisa: paisaSchema })),
});

export type CartLine = z.infer<typeof cartLineSchema>;
export type CartQuoteRequest = z.infer<typeof cartQuoteRequestSchema>;
export type CartQuoteResponse = z.infer<typeof cartQuoteResponseSchema>;
