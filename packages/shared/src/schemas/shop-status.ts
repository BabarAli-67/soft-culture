import { z } from "zod";
import { timestampSchema } from "./common.js";

/** GET /v1/shop/status */
export const shopStatusResponseSchema = z.object({
  isOpen: z.boolean(),
  reason: z.enum(["HOURS", "OVERRIDE", "HOLIDAY"]),
  opensAt: timestampSchema.optional(),
  closesAt: timestampSchema.optional(),
  nextOpenAt: timestampSchema.optional(),
  busyEtaMinutes: z.int().nonnegative(),
});

export type ShopStatusResponse = z.infer<typeof shopStatusResponseSchema>;
