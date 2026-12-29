import { z } from "zod";
import { coordinatesSchema, idSchema, slugSchema } from "./common.js";

export const branchSummarySchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string(),
  city: z.string().nullable(),
  centre: coordinatesSchema.nullable(),
});
export const branchesListSchema = z.object({ branches: z.array(branchSummarySchema) });

export const nearestBranchRequestSchema = coordinatesSchema;
export const nearestBranchResponseSchema = z.object({
  branch: branchSummarySchema.nullable(),
  distanceKm: z.number().nonnegative().nullable(),
});
