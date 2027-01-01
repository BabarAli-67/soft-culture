import { DomainError } from "./errors.js";
import type { Permission } from "./rbac.js";

/** Order and payment life cycles: see the spec. */

export const ORDER_TYPES = ["DELIVERY", "PICKUP", "DINE_IN"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PLACED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "PICKED_UP",
  "CANCELLED",
  "REFUNDED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** "system" is the server itself: a verified payment or an expiry job. No role can hold it. */
export type Trigger = Permission | "system";

interface Transition {
  to: OrderStatus;
  by: Trigger;
  type?: OrderType;
}

const ORDER_TRANSITIONS: Record<OrderStatus, readonly Transition[]> = {
  PENDING_PAYMENT: [
    { to: "PLACED", by: "system" },
    { to: "CANCELLED", by: "system" },
  ],
  PLACED: [
    { to: "PREPARING", by: "kds.advance" },
    { to: "CANCELLED", by: "orders.cancel" },
  ],
  PREPARING: [
    { to: "READY", by: "kds.advance" },
    { to: "CANCELLED", by: "orders.cancel" },
  ],
  READY: [
    { to: "OUT_FOR_DELIVERY", by: "delivery.assign", type: "DELIVERY" },
    { to: "PICKED_UP", by: "kds.advance", type: "PICKUP" },
  ],
  OUT_FOR_DELIVERY: [{ to: "DELIVERED", by: "delivery.complete" }],
  DELIVERED: [{ to: "REFUNDED", by: "orders.refund" }],
  PICKED_UP: [{ to: "REFUNDED", by: "orders.refund" }],
  CANCELLED: [],
  REFUNDED: [],
};

export type OrderStateErrorCode = "ILLEGAL_TRANSITION" | "WRONG_ORDER_TYPE" | "WRONG_PERMISSION";

export class OrderStateError extends DomainError<OrderStateErrorCode> {
  override readonly name = "OrderStateError";
}

/** The statuses an order of this type can move to next. */
export function nextStatuses(from: OrderStatus, orderType: OrderType): OrderStatus[] {
  return ORDER_TRANSITIONS[from].filter((next) => !next.type || next.type === orderType).map((next) => next.to);
}

/**
 * The right a move needs, or null when an order simply cannot make that move.
 *
 * The staff screens use this to work out which buttons to show, and the server
 * uses it to pick the right to check before it moves anything.
 */
export function triggerFor(from: OrderStatus, to: OrderStatus, orderType: OrderType): Trigger | null {
  const transition = ORDER_TRANSITIONS[from].find((next) => next.to === to);
  if (!transition || (transition.type && transition.type !== orderType)) return null;
  return transition.by;
}

/**
 * Throws unless an order may move `from` → `to` using `permission`.
 *
 * This checks that the permission is the right one for the move, not that the
 * user holds it: call `can(role, permission)` for that.
 */
export function assertTransition(from: OrderStatus, to: OrderStatus, permission: Trigger, orderType: OrderType): void {
  const transition = ORDER_TRANSITIONS[from].find((next) => next.to === to);
  if (!transition) throw new OrderStateError("ILLEGAL_TRANSITION", `An order cannot go from ${from} to ${to}`);
  if (transition.type && transition.type !== orderType) {
    throw new OrderStateError("WRONG_ORDER_TYPE", `A ${orderType} order cannot go from ${from} to ${to}`);
  }
  if (transition.by !== permission) {
    throw new OrderStateError("WRONG_PERMISSION", `${from} to ${to} needs ${transition.by}, not ${permission}`);
  }
}

export const PAYMENT_METHODS = ["COD", "JAZZCASH", "EASYPAISA", "CARD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Ways to pay that send the customer to another company. Cash is the only other one. */
export const ONLINE_PAYMENT_METHODS = ["JAZZCASH", "EASYPAISA", "CARD"] as const;
export type OnlinePaymentMethod = (typeof ONLINE_PAYMENT_METHODS)[number];

/** FLAGGED: money arrived that does not fit the order, so a person has to look. */
export const PAYMENT_STATUSES = ["UNPAID", "PAID", "FAILED", "FLAGGED", "COD_PENDING", "COLLECTED", "REFUNDED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  UNPAID: ["PAID", "FAILED", "FLAGGED"],
  COD_PENDING: ["COLLECTED"],
  PAID: ["REFUNDED"],
  COLLECTED: ["REFUNDED"],
  // The customer tries again, or the provider corrects itself and says it was paid after all.
  FAILED: ["UNPAID", "PAID", "FLAGGED"],
  FLAGGED: [],
  REFUNDED: [],
};

export function assertPaymentTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!PAYMENT_TRANSITIONS[from].includes(to)) {
    throw new OrderStateError("ILLEGAL_TRANSITION", `A payment cannot go from ${from} to ${to}`);
  }
}
