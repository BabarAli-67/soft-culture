import { z } from "zod";
import { ADD_ON_GROUP_TYPES } from "../pricing.js";
import { idSchema, paisaSchema, slugSchema } from "./common.js";

/** GET /v1/menu and GET /v1/products/:slug */

export const addOnOptionSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  pricePaisa: paisaSchema,
  isAvailable: z.boolean(),
});

export const addOnGroupSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    type: z.enum(ADD_ON_GROUP_TYPES),
    min: z.int().nonnegative(),
    max: z.int().positive(),
    required: z.boolean(),
    options: z.array(addOnOptionSchema).min(1),
  })
  .refine((group) => group.min <= group.max, { path: ["min"], message: "min is more than max" })
  .refine((group) => group.type === "MULTI" || group.max === 1, {
    path: ["max"],
    message: "Only a MULTI group can allow more than one option",
  });

/** Has the shape `linePrice` and `checkSelection` take, so it can be priced directly. */
export const productSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string().min(1),
  description: z.string(),
  basePricePaisa: paisaSchema,
  tags: z.array(z.string()),
  temperature: z.enum(["HOT", "ICED"]),
  caffeine: z.boolean(),
  imageUrl: z.string().min(1),
  isFeatured: z.boolean(),
  soldOut: z.boolean(),
  groups: z.array(addOnGroupSchema),
});

const categorySummary = { id: idSchema, slug: slugSchema, name: z.string().min(1) };

export const menuResponseSchema = z.object({
  categories: z.array(z.object({ ...categorySummary, products: z.array(productSchema) })),
});

export const productResponseSchema = productSchema.extend({ category: z.object(categorySummary) });

export type Product = z.infer<typeof productSchema>;
export type MenuResponse = z.infer<typeof menuResponseSchema>;
export type ProductResponse = z.infer<typeof productResponseSchema>;
