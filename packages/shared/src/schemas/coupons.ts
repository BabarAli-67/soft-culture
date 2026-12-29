import { z } from "zod";
import { COUPON_KINDS, COUPON_REFUSALS, COUPON_SCOPES, LEAST_CODE, MOST_CODE, tidyCode } from "../coupons.js";
import { idSchema, paisaSchema, timestampSchema } from "./common.js";

/** Discount codes: what the shop sets, and what a customer's cart is told. */

/**
 * A code as somebody types it. Tidied on the way in, so the rest of the system
 * only ever sees the one form and nothing has to remember to tidy it again.
 */
export const couponCodeSchema = z
  .string()
  .min(1)
  .max(MOST_CODE + 16)
  .transform(tidyCode)
  .refine((code) => code.length >= LEAST_CODE && code.length <= MOST_CODE, "A code is 3 to 32 letters or digits")
  .refine((code) => /^[A-Z0-9]+$/u.test(code), "A code is letters and digits only");

export const couponSchema = z.object({
  id: idSchema,
  code: z.string(),
  kind: z.enum(COUPON_KINDS),
  value: z.int(),
  minOrderPaisa: paisaSchema,
  maxDiscountPaisa: paisaSchema.nullable(),
  totalCap: z.int().positive().nullable(),
  perCustomerCap: z.int().positive().nullable(),
  used: z.int().nonnegative(),
  startsAt: timestampSchema,
  endsAt: timestampSchema,
  scope: z.enum(COUPON_SCOPES),
  categoryIds: z.array(idSchema),
  productIds: z.array(idSchema),
  firstOrderOnly: z.boolean(),
  stackable: z.boolean(),
  isActive: z.boolean(),
});

export const couponListSchema = z.object({ coupons: z.array(couponSchema) });

export const couponWriteSchema = z
  .object({
    code: couponCodeSchema,
    kind: z.enum(COUPON_KINDS),
    /** Basis points for a share, paisa for an amount, 0 for free delivery. */
    value: z.int().nonnegative(),
    minOrderPaisa: paisaSchema.default(0),
    maxDiscountPaisa: paisaSchema.positive().nullable().default(null),
    totalCap: z.int().positive().nullable().default(null),
    perCustomerCap: z.int().positive().nullable().default(null),
    startsAt: timestampSchema,
    endsAt: timestampSchema,
    scope: z.enum(COUPON_SCOPES).default("ALL"),
    categoryIds: z.array(idSchema).default([]),
    productIds: z.array(idSchema).default([]),
    firstOrderOnly: z.boolean().default(false),
    stackable: z.boolean().default(false),
  })
  .refine((one) => one.endsAt > one.startsAt, { message: "The last day cannot come before the first", path: ["endsAt"] })
  .refine((one) => (one.kind === "PERCENT" ? one.value >= 1 && one.value <= 10_000 : true), {
    message: "A share is between 0.01% and 100%",
    path: ["value"],
  })
  .refine((one) => (one.kind === "FIXED" ? one.value > 0 : true), { message: "An amount off has to be more than nothing", path: ["value"] })
  .refine((one) => (one.kind === "FREE_DELIVERY" ? one.value === 0 : true), { message: "Free delivery takes no value", path: ["value"] })
  .refine((one) => (one.scope === "CATEGORY" ? one.categoryIds.length > 0 : true), { message: "Name at least one kind of drink", path: ["categoryIds"] })
  .refine((one) => (one.scope === "PRODUCT" ? one.productIds.length > 0 : true), { message: "Name at least one drink", path: ["productIds"] });

export const couponActiveSchema = z.object({ isActive: z.boolean() });

/** Who used what, for the panel. */
export const redemptionSchema = z.object({
  id: idSchema,
  orderCode: z.string(),
  phoneE164: z.string(),
  discountPaisa: paisaSchema,
  createdAt: timestampSchema,
});

export const redemptionListSchema = z.object({
  coupon: couponSchema,
  redemptions: z.array(redemptionSchema),
});

/** What the cart gets back when a code is tried. */
export const couponTriedSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    code: z.string(),
    kind: z.enum(COUPON_KINDS),
    /** What it takes off the lines, and off the delivery charge. */
    discountPaisa: paisaSchema,
    deliveryOffPaisa: paisaSchema,
    /** Said in words, for the cart to show. */
    says: z.string(),
  }),
  z.object({
    ok: z.literal(false),
    code: z.string(),
    why: z.enum(COUPON_REFUSALS),
    says: z.string(),
  }),
]);

export type Coupon = z.infer<typeof couponSchema>;
export type CouponList = z.infer<typeof couponListSchema>;
export type CouponWrite = z.infer<typeof couponWriteSchema>;
export type CouponActive = z.infer<typeof couponActiveSchema>;
export type Redemption = z.infer<typeof redemptionSchema>;
export type RedemptionList = z.infer<typeof redemptionListSchema>;
export type CouponTried = z.infer<typeof couponTriedSchema>;
