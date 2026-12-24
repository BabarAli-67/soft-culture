import type { OrderReceiptResponse } from "@sc/shared";

/** What the customer needs to know about the money, from our own API's answer only. */
export type PaymentView = "waiting" | "failed" | "checking" | "settled";

export function paymentView({ status, paymentStatus }: Pick<OrderReceiptResponse, "status" | "paymentStatus">): PaymentView {
  if (paymentStatus === "FLAGGED") return "checking";
  if (status !== "PENDING_PAYMENT") return "settled";
  return paymentStatus === "FAILED" ? "failed" : "waiting";
}

/** Quick at first, because the answer is usually there within seconds, then slower. */
const WAITS = [2_000, 4_000, 8_000, 15_000];
export const waitBefore = (question: number): number => WAITS[Math.min(question, WAITS.length - 1)]!;

/** After this long the page stops asking by itself. The API has cancelled the order by then. */
export const ASK_FOR = 40 * 60_000;
