import { z } from "zod";
import { idSchema, paisaSchema, slugSchema } from "./common.js";

export const SUBSCRIPTION_KINDS = ["BEANS", "CUPS"] as const;
export const SUBSCRIPTION_STATUSES = ["ACTIVE", "CANCELLED", "EXPIRED"] as const;

export const subscriptionPlanSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string(),
  description: z.string(),
  kind: z.enum(SUBSCRIPTION_KINDS),
  pricePaisa: paisaSchema,
  periodDays: z.int().positive(),
  cupsIncluded: z.int().positive().nullable(),
  autoCharge: z.boolean(),
  isActive: z.boolean(),
});
export const subscriptionPlansListSchema = z.object({ plans: z.array(subscriptionPlanSchema) });

export const subscriptionPlanWriteSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  kind: z.enum(SUBSCRIPTION_KINDS),
  pricePaisa: paisaSchema,
  periodDays: z.int().min(1).max(365),
  cupsIncluded: z.int().positive().nullable(),
  autoCharge: z.boolean(),
  isActive: z.boolean(),
});

export const subscriptionSummarySchema = z.object({
  id: idSchema,
  planId: idSchema,
  planName: z.string(),
  kind: z.enum(SUBSCRIPTION_KINDS),
  status: z.enum(SUBSCRIPTION_STATUSES),
  startedAt: z.iso.datetime(),
  periodEndsAt: z.iso.datetime(),
  nextRenewalAt: z.iso.datetime().nullable(),
  cupsRemaining: z.int().nonnegative().nullable(),
  autoRenew: z.boolean(),
});
export const subscriptionsListSchema = z.object({ subscriptions: z.array(subscriptionSummarySchema) });

export const subscriptionBuyRequestSchema = z.object({ planId: idSchema });
export const subscriptionBuyResponseSchema = z.object({
  subscriptionId: idSchema,
  renewal: z.object({ kind: z.enum(["AUTO", "LINK"]), url: z.string().optional() }),
});
