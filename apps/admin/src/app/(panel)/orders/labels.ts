import type { OrderStatus, PaymentMethod, PaymentStatus } from "@sc/shared";

/** The words staff use, not the words the database uses. */

export const STATUS_WORDS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Waiting to be paid",
  PLACED: "New",
  PREPARING: "Being made",
  READY: "Ready",
  OUT_FOR_DELIVERY: "On its way",
  DELIVERED: "Delivered",
  PICKED_UP: "Picked up",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

export const PAYMENT_WORDS: Record<PaymentStatus, string> = {
  UNPAID: "Not paid",
  PAID: "Paid",
  FAILED: "Payment failed",
  FLAGGED: "Needs a look",
  COD_PENDING: "Cash on delivery",
  COLLECTED: "Cash taken",
  REFUNDED: "Refunded",
};

/** Words shown on the admin. The JAZZCASH slot is reused as the shop's own
 *  generic "Online payment" channel (QR / bank transfer) — the enum name stays
 *  for DB compatibility, but the label is what staff read. */
export const METHOD_WORDS: Record<PaymentMethod, string> = {
  COD: "Cash",
  JAZZCASH: "Online payment (QR / bank)",
  EASYPAISA: "Online payment (QR / bank)",
  CARD: "Card",
};

/** Red for problem and in-progress orders so they jump out of the table; green
 *  when the order is finished. Ready sits between — soft amber. */
export const STATUS_TONE: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "bg-red-100 text-red-900 ring-1 ring-red-200",
  PLACED: "bg-red-100 text-red-900 ring-1 ring-red-200",
  PREPARING: "bg-red-100 text-red-900 ring-1 ring-red-200",
  OUT_FOR_DELIVERY: "bg-red-100 text-red-900 ring-1 ring-red-200",
  READY: "bg-amber-100 text-amber-900",
  DELIVERED: "bg-emerald-100 text-emerald-900",
  PICKED_UP: "bg-emerald-100 text-emerald-900",
  CANCELLED: "bg-red-200 text-red-950 ring-1 ring-red-300",
  REFUNDED: "bg-red-200 text-red-950 ring-1 ring-red-300",
};

/** True when a status should be flagged red on summary rows (problem or
 *  active). Completed orders return false. */
export const isActiveOrProblem = (status: OrderStatus): boolean =>
  status !== "DELIVERED" && status !== "PICKED_UP" && status !== "READY";

/** 26 Dec, 2:05 pm — Karachi, because that is where the shop is. */
export function whenWords(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}
