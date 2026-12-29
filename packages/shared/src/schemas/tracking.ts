import { z } from "zod";
import { ORDER_STATUSES, type OrderStatus, type OrderType } from "../order-state.js";
import { orderReceiptResponseSchema } from "./checkout.js";
import { coordinatesSchema, orderCodeSchema, phoneSchema, timestampSchema } from "./common.js";

/** GET /v1/orders/:code/track?phone= */

export const trackingRequestSchema = z.object({ code: orderCodeSchema, phone: phoneSchema });

/**
 * Everything the receipt says, plus where the order has got to. One request, so a
 * page that has just reconnected can replace its whole state in one go.
 */
export const trackingResponseSchema = orderReceiptResponseSchema.extend({
  /** Every status the order has been through, oldest first. */
  timeline: z.array(z.object({ status: z.enum(ORDER_STATUSES), at: timestampSchema })),
  /** Roughly how many more minutes the customer should expect to wait. */
  etaMinutes: z.int().nonnegative().optional(),
  // A plain string on the way out: the number is already in E.164 by then, and the
  // API's own documentation cannot describe a field that rewrites what it is given.
  rider: z.object({ name: z.string(), phone: z.string() }).optional(),
  /** Short-lived; opens the live updates for this order only. */
  trackingToken: z.string().min(1),
  /** When that pass stops working, so the page can quietly fetch a new one. */
  tokenExpiresAt: timestampSchema,
  /** Where the rider's phone was last reported, while the order is on the way. */
  riderLocation: coordinatesSchema.extend({ updatedAt: timestampSchema }).nullable().optional(),
});

/**
 * What the live connection sends. It says only that something moved: the page then
 * asks for the whole state again, so a message that never arrived cannot leave it wrong.
 */
export const orderUpdateSchema = z.object({
  code: orderCodeSchema,
  status: z.enum(ORDER_STATUSES),
  at: timestampSchema,
});

export type TrackingRequest = z.infer<typeof trackingRequestSchema>;
export type TrackingResponse = z.infer<typeof trackingResponseSchema>;
export type OrderUpdate = z.infer<typeof orderUpdateSchema>;

/** The statuses shown as a row of steps on the order page, in order. */
const DELIVERY_STEPS = ["PLACED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED"] as const satisfies readonly OrderStatus[];
const PICKUP_STEPS = ["PLACED", "PREPARING", "READY", "PICKED_UP"] as const satisfies readonly OrderStatus[];

export const trackSteps = (type: OrderType): readonly OrderStatus[] => (type === "PICKUP" ? PICKUP_STEPS : DELIVERY_STEPS);

/** An order that ended badly: it has left the row of steps and goes no further. */
export const STOPPED_STATUSES = ["CANCELLED", "REFUNDED"] as const satisfies readonly OrderStatus[];

export const hasStopped = (status: OrderStatus): boolean => (STOPPED_STATUSES as readonly OrderStatus[]).includes(status);

/**
 * How long a customer should still expect to wait, in whole minutes.
 *
 * The kitchen target is the shop's own setting. The two numbers below are
 * placeholders until the shop times real runs — CHECK before go-live.
 */
export const DELIVERY_MINUTES = 15;
export const HANDOVER_MINUTES = 10;

export function minutesLeft(order: {
  status: OrderStatus;
  type: OrderType;
  /** When it became a real order. Null while the payment is still pending. */
  placedAt: Date | null;
  prepTargetMinutes: number;
  now: Date;
}): number | undefined {
  const { status, type, placedAt, prepTargetMinutes, now } = order;
  const onTheRoad = type === "DELIVERY" ? DELIVERY_MINUTES : 0;
  const whole = (minutes: number) => Math.max(0, Math.ceil(minutes));

  switch (status) {
    case "PENDING_PAYMENT":
    case "DELIVERED":
    case "PICKED_UP":
    case "CANCELLED":
    case "REFUNDED":
      return undefined;
    case "PLACED":
    case "PREPARING": {
      if (!placedAt) return undefined;
      const gone = (now.getTime() - placedAt.getTime()) / 60_000;
      return whole(prepTargetMinutes + onTheRoad - gone);
    }
    case "READY":
      return whole(onTheRoad);
    case "OUT_FOR_DELIVERY":
      return HANDOVER_MINUTES;
  }
}
