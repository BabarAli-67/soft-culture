import { z } from "zod";
import { coordinatesSchema, orderCodeSchema } from "./common.js";

export const riderLocationSchema = coordinatesSchema.extend({
  orderCode: orderCodeSchema,
});

export const trackRiderLocationSchema = coordinatesSchema.extend({
  updatedAt: z.iso.datetime(),
});
