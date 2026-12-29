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

export const METHOD_WORDS: Record<PaymentMethod, string> = {
  COD: "Cash",
  JAZZCASH: "JazzCash",
  EASYPAISA: "EasyPaisa",
  CARD: "Card",
};

/** A quiet colour for a status, so a full table is still readable. */
export const STATUS_TONE: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "bg-amber-100 text-amber-900",
  PLACED: "bg-[color:var(--honey)]/40 text-[color:var(--roast)]",
  PREPARING: "bg-sky-100 text-sky-900",
  READY: "bg-emerald-100 text-emerald-900",
  OUT_FOR_DELIVERY: "bg-indigo-100 text-indigo-900",
  DELIVERED: "bg-stone-200 text-stone-800",
  PICKED_UP: "bg-stone-200 text-stone-800",
  CANCELLED: "bg-rose-100 text-rose-900",
  REFUNDED: "bg-rose-100 text-rose-900",
};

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
