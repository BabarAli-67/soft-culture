import { slugSchema } from "@sc/shared";
import { z } from "zod";

/** `?branch=` on public routes. Without it, the first branch answers. */
export const branchQuerySchema = z.object({ branch: slugSchema.default("main") });
export type BranchQuery = z.infer<typeof branchQuerySchema>;
