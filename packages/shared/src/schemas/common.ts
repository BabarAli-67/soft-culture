import { z } from "zod";
import { normalizePhone, PhoneError } from "../phone.js";

export const idSchema = z.uuidv7();
export const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Expected a lowercase slug");
export const paisaSchema = z.int().nonnegative();
export const timestampSchema = z.iso.datetime({ offset: true });

export const coordinatesSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/** Accepts any form `normalizePhone` does and outputs E.164. */
export const phoneSchema = z.string().transform((input, context) => {
  try {
    return normalizePhone(input);
  } catch (error) {
    if (!(error instanceof PhoneError)) throw error;
    context.issues.push({ code: "custom", message: error.message, input, params: { reason: error.code } });
    return z.NEVER;
  }
});

/** "SC-" and six Crockford base32 characters, which leave out I, L, O and U. */
export const orderCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^SC-[0-9A-HJKMNP-TV-Z]{6}$/, "Expected an order code like SC-7K2M9X");
