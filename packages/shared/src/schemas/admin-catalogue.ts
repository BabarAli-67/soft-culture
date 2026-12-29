import { z } from "zod";
import { ADD_ON_GROUP_TYPES } from "../pricing.js";
import { amountProblem, amountReason, BASE_UNITS, type BaseUnit, MOST_PER_LINE } from "../units.js";
import { idSchema, paisaSchema, slugSchema, timestampSchema } from "./common.js";

/** Everything under /v1/admin/catalogue and /v1/admin/materials. */

export const TEMPERATURES = ["HOT", "ICED"] as const;

/** Photos the shop may upload. The server checks the bytes as well as this list. */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
export const IMAGE_EXTENSIONS: Record<ImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
/** 2 MB, as the card says. */
export const MOST_IMAGE_BYTES = 2 * 1024 * 1024;

const name = z.string().trim().min(1).max(120);
const longer = z.string().trim().max(2_000);

/* ---------------------------------------------------------------- categories */

export const adminCategorySchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string(),
  sortOrder: z.int(),
  isVisible: z.boolean(),
  isArchived: z.boolean(),
  version: z.int().positive(),
  productCount: z.int().nonnegative(),
});

export const categoryWriteSchema = z.object({
  name,
  slug: slugSchema.optional(),
  sortOrder: z.int().min(0).max(9_999).optional(),
  isVisible: z.boolean().optional(),
});

export const adminCategoryListSchema = z.object({ categories: z.array(adminCategorySchema) });

/* ------------------------------------------------------------------ products */

export const adminProductRowSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string(),
  categoryId: idSchema,
  categoryName: z.string(),
  basePricePaisa: paisaSchema,
  temperature: z.enum(TEMPERATURES),
  caffeine: z.boolean(),
  isAvailable: z.boolean(),
  isFeatured: z.boolean(),
  isArchived: z.boolean(),
  needsReview: z.boolean(),
  imageUrl: z.string(),
  sortOrder: z.int(),
  version: z.int().positive(),
  updatedAt: timestampSchema,
});

export const adminProductDetailSchema = adminProductRowSchema.extend({
  description: z.string(),
  tags: z.array(z.string()),
  previousSlugs: z.array(z.string()),
  groupIds: z.array(idSchema),
});

export const adminProductListSchema = z.object({
  products: z.array(adminProductRowSchema),
  total: z.int().nonnegative(),
});

export const adminProductQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  categoryId: idSchema.optional(),
  /** Archived rows are out of the way unless asked for. */
  archived: z.enum(["hide", "show", "only"]).default("hide"),
});

export const productWriteSchema = z.object({
  name,
  slug: slugSchema.optional(),
  categoryId: idSchema,
  description: longer,
  basePricePaisa: paisaSchema,
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  temperature: z.enum(TEMPERATURES),
  caffeine: z.boolean(),
  imageUrl: z.string().trim().min(1).max(500),
  sortOrder: z.int().min(0).max(9_999).optional(),
  isFeatured: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  needsReview: z.boolean().optional(),
  /** The add-on groups this drink offers, in the order they are shown. */
  groupIds: z.array(idSchema).max(20).optional(),
});

/* ------------------------------------------------------------------- add-ons */

export const adminAddOnOptionSchema = z.object({
  id: idSchema,
  name: z.string(),
  pricePaisa: paisaSchema,
  sortOrder: z.int(),
  isAvailable: z.boolean(),
  isArchived: z.boolean(),
});

export const adminAddOnGroupSchema = z.object({
  id: idSchema,
  name: z.string(),
  type: z.enum(ADD_ON_GROUP_TYPES),
  min: z.int().nonnegative(),
  max: z.int().positive(),
  required: z.boolean(),
  sortOrder: z.int(),
  isArchived: z.boolean(),
  version: z.int().positive(),
  productCount: z.int().nonnegative(),
  options: z.array(adminAddOnOptionSchema),
});

export const adminAddOnListSchema = z.object({ groups: z.array(adminAddOnGroupSchema) });

export const addOnGroupWriteSchema = z
  .object({
    name,
    type: z.enum(ADD_ON_GROUP_TYPES),
    min: z.int().min(0).max(20),
    max: z.int().min(1).max(20),
    required: z.boolean(),
    sortOrder: z.int().min(0).max(9_999).optional(),
  })
  .refine((group) => group.min <= group.max, { path: ["min"], message: "min is more than max" })
  .refine((group) => group.type === "MULTI" || group.max === 1, {
    path: ["max"],
    message: "Only a MULTI group can allow more than one option",
  });

export const addOnOptionWriteSchema = z.object({
  name,
  pricePaisa: paisaSchema,
  sortOrder: z.int().min(0).max(9_999).optional(),
  isAvailable: z.boolean().optional(),
});

/* ---------------------------------------------------------- raw materials */

export const adminMaterialSchema = z.object({
  id: idSchema,
  name: z.string(),
  unit: z.enum(BASE_UNITS),
  costPerUnitPaisa: paisaSchema,
  lowStockAt: z.number(),
  supplier: z.string().nullable(),
  isArchived: z.boolean(),
  version: z.int().positive(),
  /** How many drinks and add-ons name this material, so nothing is archived by surprise. */
  usedBy: z.int().nonnegative(),
});

export const adminMaterialListSchema = z.object({ materials: z.array(adminMaterialSchema) });

export const materialWriteSchema = z
  .object({
    name,
    unit: z.enum(BASE_UNITS),
    costPerUnitPaisa: paisaSchema,
    lowStockAt: z.number().min(0),
    supplier: z.string().trim().max(120).nullable().default(null),
  })
  .check((context) => {
    const { lowStockAt, unit } = context.value;
    const problem = amountProblem(lowStockAt, unit);
    if (problem !== null) context.issues.push({ code: "custom", path: ["lowStockAt"], message: amountReason(problem, unit), input: lowStockAt });
  });

/* ----------------------------------------------------------------- recipes */

/**
 * One line of a recipe. The unit travels with the line so the server can refuse
 * a line written in the wrong one, instead of quietly taking grams for millilitres.
 */
export const recipeLineSchema = z.object({
  materialId: idSchema,
  unit: z.enum(BASE_UNITS),
  amount: z.number().min(-MOST_PER_LINE).max(MOST_PER_LINE),
});

export const recipeSaveSchema = z.object({ lines: z.array(recipeLineSchema).max(40) });

export const recipeLineViewSchema = recipeLineSchema.extend({
  materialName: z.string(),
  costPaisa: paisaSchema,
});

export const recipeViewSchema = z.object({
  /** The drink or the add-on option this recipe belongs to. */
  ownerId: idSchema,
  ownerName: z.string(),
  lines: z.array(recipeLineViewSchema),
  totalCostPaisa: paisaSchema,
});

/* ----------------------------------------------------------------- uploads */

export const uploadAskSchema = z.object({
  contentType: z.enum(IMAGE_TYPES),
  bytes: z.int().positive().max(MOST_IMAGE_BYTES),
});

export const uploadLinkSchema = z.object({
  /** Where to PUT the bytes. Good once, and only for a short while. */
  uploadUrl: z.string(),
  /** Headers the PUT must carry. */
  headers: z.record(z.string(), z.string()),
  /** Where the photo will live afterwards. Save this on the drink. */
  imageUrl: z.string(),
  expiresAt: timestampSchema,
  mostBytes: z.int().positive(),
});

/* -------------------------------------------------------------------- types */

export type AdminCategory = z.infer<typeof adminCategorySchema>;
export type CategoryWrite = z.infer<typeof categoryWriteSchema>;
export type AdminProductRow = z.infer<typeof adminProductRowSchema>;
export type AdminProductDetail = z.infer<typeof adminProductDetailSchema>;
export type AdminProductList = z.infer<typeof adminProductListSchema>;
export type AdminProductQuery = z.infer<typeof adminProductQuerySchema>;
export type ProductWrite = z.infer<typeof productWriteSchema>;
export type AdminAddOnGroup = z.infer<typeof adminAddOnGroupSchema>;
export type AdminAddOnOption = z.infer<typeof adminAddOnOptionSchema>;
export type AddOnGroupWrite = z.infer<typeof addOnGroupWriteSchema>;
export type AddOnOptionWrite = z.infer<typeof addOnOptionWriteSchema>;
export type AdminMaterial = z.infer<typeof adminMaterialSchema>;
export type MaterialWrite = z.infer<typeof materialWriteSchema>;
export type RecipeLine = z.infer<typeof recipeLineSchema>;
export type RecipeSave = z.infer<typeof recipeSaveSchema>;
export type RecipeView = z.infer<typeof recipeViewSchema>;
export type UploadAsk = z.infer<typeof uploadAskSchema>;
export type UploadLink = z.infer<typeof uploadLinkSchema>;
export type { BaseUnit };
