import { z } from "zod";
import { idSchema, paisaSchema, phoneSchema } from "./common.js";

/** A 12-character Crockford base32 code (printed in groups of 4). */
export const giftCardCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^[0-9A-HJKMNP-TV-Z]{12}$/, "Expected a 12-character gift card code"));

export const giftCardPinSchema = z.string().trim().regex(/^\d{4}$/, "A four-digit PIN");

export const giftCardBuyRequestSchema = z.object({
  amountPaisa: paisaSchema.refine((value) => value >= 10_000 && value <= 10_000_000, "Rs 100 to Rs 100,000"),
  recipientPhone: phoneSchema.optional(),
});
export const giftCardBuyResponseSchema = z.object({
  code: z.string(),
  pin: z.string(),
  expiresAt: z.iso.datetime(),
});

export const giftCardBalanceRequestSchema = z.object({
  code: giftCardCodeSchema,
  pin: giftCardPinSchema,
});
export const giftCardBalanceResponseSchema = z.object({
  code: z.string(),
  balancePaisa: paisaSchema,
  expiresAt: z.iso.datetime(),
});

export const giftCardApplySchema = z.object({
  code: giftCardCodeSchema,
  pin: giftCardPinSchema,
});

export const adminGiftCardSchema = z.object({
  id: idSchema,
  code: z.string(),
  initialPaisa: paisaSchema,
  balancePaisa: paisaSchema,
  status: z.string(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export const adminGiftCardsListSchema = z.object({ cards: z.array(adminGiftCardSchema) });
