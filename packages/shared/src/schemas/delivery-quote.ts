import { z } from "zod";
import { coordinatesSchema, paisaSchema } from "./common.js";

/** POST /v1/delivery/quote */

export const deliveryQuoteRequestSchema = coordinatesSchema;

const distances = { distanceKm: z.number().nonnegative(), maxRadiusKm: z.number().positive() };

/** Out of range has no fee, so an address we cannot reach can never be charged. */
export const deliveryQuoteResponseSchema = z.discriminatedUnion("inRange", [
  z.object({ inRange: z.literal(true), feePaisa: paisaSchema, ...distances }),
  z.object({ inRange: z.literal(false), feePaisa: z.null(), ...distances }),
]);

export type DeliveryQuoteRequest = z.infer<typeof deliveryQuoteRequestSchema>;
export type DeliveryQuoteResponse = z.infer<typeof deliveryQuoteResponseSchema>;
