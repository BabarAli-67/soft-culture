import { z } from "zod";
import { ONLINE_PAYMENT_METHODS } from "../order-state.js";
import { phoneSchema } from "./common.js";

/** How to continue to the payment provider. Cash on delivery has no next step. */
export const paymentStepSchema = z.discriminatedUnion("next", [
  z.object({ next: z.literal("NONE") }),
  /** The order is saved but the payment company could not be reached. Pay from the order page. */
  z.object({ next: z.literal("LATER") }),
  z.object({ next: z.literal("REDIRECT"), url: z.url() }),
  z.object({ next: z.literal("FORM_POST"), url: z.url(), fields: z.record(z.string(), z.string()) }),
]);

/** POST /v1/orders/:code/pay: another try at paying for an order that is still waiting. */
export const orderPayRequestSchema = z.object({
  phone: phoneSchema,
  /** Pay another way than the order was placed with. Cash is not one of them. */
  paymentMethod: z.enum(ONLINE_PAYMENT_METHODS).optional(),
});
export const orderPayResponseSchema = z.object({ payment: paymentStepSchema });

/** What the checkout may offer right now, and why a payment did not work. */
export const DECLINE_REASONS = [
  "NO_MONEY",
  "STOPPED_BY_CUSTOMER",
  "STOPPED_BY_BANK",
  "WRONG_DETAILS",
  "EXPIRED",
  "LIMIT_REACHED",
  "PROVIDER_DOWN",
  "UNKNOWN",
] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

/** POST /v1/otp/request: sends a code to this phone. */
export const phoneCodeRequestSchema = z.object({ phone: phoneSchema });
export const phoneCodeResponseSchema = z.object({ validForSeconds: z.int().positive() });

export const phoneCodeSchema = z.string().trim().regex(/^\d{6}$/, "Enter the 6 digits we sent you");

export type PaymentStep = z.infer<typeof paymentStepSchema>;
export type OrderPayRequest = z.output<typeof orderPayRequestSchema>;
export type OrderPayResponse = z.infer<typeof orderPayResponseSchema>;
export type PhoneCodeRequest = z.output<typeof phoneCodeRequestSchema>;
export type PhoneCodeResponse = z.infer<typeof phoneCodeResponseSchema>;
