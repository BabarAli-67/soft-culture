import type { OrderStatus, PaymentStatus } from "@sc/shared";
import type { PaymentMessage } from "./payment-provider.js";

/** Why money that arrived was not accepted as it came. */
export type FlagReason =
  | "AMOUNT_MISMATCH"
  | "CURRENCY_MISMATCH"
  | "ORDER_MISMATCH"
  | "TRANSACTION_REUSED"
  | "ORDER_UNDER_REVIEW"
  | "ORDER_CANCELLED"
  | "ALREADY_PAID";

export type Decision =
  | { do: "NOTHING" }
  | { do: "PAY" }
  | { do: "FAIL" }
  /** Keep the money on record, do not place the order, and call a person. */
  | { do: "FLAG"; reason: FlagReason }
  /** Change nothing and call a person: the message does not say enough. */
  | { do: "ASK"; reason: "UNCLEAR_MESSAGE" };

export interface Settling {
  payment: { status: PaymentStatus; amountPaisa: number };
  order: { code: string; status: OrderStatus; paymentStatus: PaymentStatus };
  /** Another payment already has this transaction id. */
  transactionUsed: boolean;
}

/** What one verified message means for its payment. It has no side effects. */
export function decide(message: PaymentMessage, { payment, order, transactionUsed }: Settling): Decision {
  // Already settled: the same message again, or a late one that no longer matters.
  if (payment.status !== "UNPAID" && payment.status !== "FAILED") return { do: "NOTHING" };
  if (message.outcome === "PENDING") return { do: "NOTHING" };
  if (message.outcome === "FAILED") return { do: payment.status === "UNPAID" ? "FAIL" : "NOTHING" };
  if (message.outcome === "UNCLEAR") return { do: "ASK", reason: "UNCLEAR_MESSAGE" };

  const { amountPaisa, currency, orderCode, providerTxnId } = message;
  if (amountPaisa === null || currency === null || providerTxnId === null) return { do: "ASK", reason: "UNCLEAR_MESSAGE" };
  if (amountPaisa !== payment.amountPaisa) return { do: "FLAG", reason: "AMOUNT_MISMATCH" };
  if (currency !== "PKR") return { do: "FLAG", reason: "CURRENCY_MISMATCH" };
  // The payment was found by its reference, which nobody can guess. Not every company
  // sends the order's own code back; one that does must send the right one.
  if (orderCode !== null && orderCode !== order.code) return { do: "FLAG", reason: "ORDER_MISMATCH" };
  if (transactionUsed) return { do: "FLAG", reason: "TRANSACTION_REUSED" };
  if (order.paymentStatus === "FLAGGED") return { do: "FLAG", reason: "ORDER_UNDER_REVIEW" };
  if (order.status === "CANCELLED") return { do: "FLAG", reason: "ORDER_CANCELLED" };
  if (order.status !== "PENDING_PAYMENT") return { do: "FLAG", reason: "ALREADY_PAID" };
  return { do: "PAY" };
}
