import { z } from "zod";
import { idSchema, paisaSchema } from "./common.js";

/** What the customer sees on their account: current stamps and what a reward is worth. */
export const loyaltyBalanceSchema = z.object({
  stamps: z.int().nonnegative(),
  stampsPerReward: z.int().positive(),
  rewardValuePaisa: paisaSchema,
});
export type LoyaltyBalance = z.infer<typeof loyaltyBalanceSchema>;

export const upsellSuggestionSchema = z.object({
  ruleId: idSchema,
  product: z.object({
    id: idSchema,
    slug: z.string(),
    name: z.string(),
    imageUrl: z.string(),
  }),
  pricePaisa: paisaSchema,
});
export type UpsellSuggestion = z.infer<typeof upsellSuggestionSchema>;
export const upsellSuggestionsSchema = z.object({ suggestions: z.array(upsellSuggestionSchema) });

export const upsellRuleSchema = z.object({
  id: idSchema,
  triggerProductId: idSchema.nullable(),
  triggerCategoryId: idSchema.nullable(),
  suggestedProductId: idSchema,
  pricePaisa: paisaSchema,
  enabled: z.boolean(),
});
export const upsellRuleWriteSchema = z
  .object({
    triggerProductId: idSchema.nullable(),
    triggerCategoryId: idSchema.nullable(),
    suggestedProductId: idSchema,
    pricePaisa: paisaSchema,
    enabled: z.boolean(),
  })
  .refine(
    (value) =>
      (value.triggerProductId && !value.triggerCategoryId) ||
      (!value.triggerProductId && value.triggerCategoryId),
    { error: "Set either a product or a category as the trigger, not both" },
  );
export const upsellRulesListSchema = z.object({ rules: z.array(upsellRuleSchema) });

/* ---- reviews ---- */

export const reviewWriteSchema = z.object({
  stars: z.int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});
export const reviewViewSchema = z.object({
  orderCode: z.string(),
  productName: z.string(),
  alreadyRated: z.boolean(),
});
export const reviewSubmittedSchema = z.object({ ok: z.literal(true) });

export const adminReviewSchema = z.object({
  id: idSchema,
  orderCode: z.string(),
  productName: z.string(),
  stars: z.int(),
  comment: z.string().nullable(),
  approved: z.boolean(),
  createdAt: z.iso.datetime(),
});
export const adminReviewsListSchema = z.object({ reviews: z.array(adminReviewSchema) });

/** One favourite on the menu page: product with its rating. */
export const favouriteProductSchema = z.object({
  productId: idSchema,
  slug: z.string(),
  name: z.string(),
  imageUrl: z.string(),
  averageStars: z.number(),
  ratingCount: z.int().nonnegative(),
});
export const favouritesListSchema = z.object({ favourites: z.array(favouriteProductSchema) });
