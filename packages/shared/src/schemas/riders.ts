import { z } from "zod";
import { idSchema, orderCodeSchema, paisaSchema, phoneSchema } from "./common.js";

const phoneE164Wire = z.string().regex(/^\+92\d{10}$/);

/* ----------- rider auth ----------- */

export const riderStartRequestSchema = z.object({ phone: phoneSchema });
export const riderStartResponseSchema = z.object({ validForSeconds: z.int().positive() });
export type RiderStartResponse = z.infer<typeof riderStartResponseSchema>;
export const riderVerifyRequestSchema = z.object({
  phone: phoneSchema,
  code: z.string().trim().regex(/^\d{6}$/, "A six-digit code"),
});
export const riderMeSchema = z.object({
  riderId: idSchema,
  name: z.string(),
  phoneE164: phoneE164Wire,
});
export type RiderMe = z.infer<typeof riderMeSchema>;

/* ----------- rider view ----------- */

export const riderOrderSchema = z.object({
  code: orderCodeSchema,
  status: z.enum(["READY", "OUT_FOR_DELIVERY", "DELIVERED"]),
  type: z.literal("DELIVERY"),
  totalPaisa: paisaSchema,
  paymentMethod: z.enum(["COD", "JAZZCASH", "EASYPAISA", "SAFEPAY"]),
  paymentStatus: z.enum(["UNPAID", "COD_PENDING", "PAID", "REFUNDED", "FAILED"]),
  address: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  customerName: z.string(),
  customerPhone: phoneE164Wire,
  scheduledFor: z.iso.datetime().nullable(),
  itemsPreview: z.array(z.string()),
});
export const riderOrdersListSchema = z.object({ orders: z.array(riderOrderSchema) });

export const riderAdvanceRequestSchema = z.object({
  to: z.enum(["OUT_FOR_DELIVERY", "DELIVERED"]),
  cashCollectedPaisa: paisaSchema.optional(),
});
export const riderAdvanceResponseSchema = z.object({ status: z.string() });

/* ----------- admin riders ----------- */

export const adminRiderSchema = z.object({
  id: idSchema,
  name: z.string(),
  phoneE164: phoneE164Wire,
  active: z.boolean(),
  busy: z.boolean(),
});
export const adminRidersListSchema = z.object({ riders: z.array(adminRiderSchema) });
export const adminRiderWriteSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phone: phoneSchema,
  active: z.boolean(),
});
export const adminAssignRiderRequestSchema = z.object({ riderId: idSchema });

export type AdminRider = z.infer<typeof adminRiderSchema>;
export type AdminRidersList = z.infer<typeof adminRidersListSchema>;

/* ----------- scheduled slots ----------- */

export const slotSchema = z.object({
  /** The slot's start, in UTC ISO. */
  at: z.iso.datetime(),
  /** How many places left. */
  remaining: z.int().nonnegative(),
});
export const slotsListSchema = z.object({
  capacity: z.int().positive(),
  slots: z.array(slotSchema),
});
