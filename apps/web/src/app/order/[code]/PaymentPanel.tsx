import { useState } from "react";
import { type OnlinePaymentMethod, orderPayResponseSchema, type PaymentMethod } from "@sc/shared";
import { post } from "@/app/checkout/api";
import { paymentLabel } from "@/app/checkout/details";
import { goToPayment } from "@/app/checkout/pay";
import type { PaymentView } from "./payment-state";

interface PaymentPanelProps {
  code: string;
  phone: string;
  view: Exclude<PaymentView, "settled">;
  /** The payment company's reason, already turned into one plain sentence. */
  why?: string;
  /** Ways to pay online that are switched on right now. */
  payWith: readonly OnlinePaymentMethod[];
  /** The way this order was placed with. */
  paidWith: PaymentMethod;
  /** The order is not what this page thought: ask again. */
  onStale: () => void;
}

const TEXT: Record<PaymentPanelProps["view"], { title: string; body: string }> = {
  waiting: {
    title: "We have not heard about your payment yet.",
    body: "If you have just paid, wait here: this page updates by itself. If you left without paying, you can pay now.",
  },
  failed: { title: "The payment did not go through.", body: "Your order is still here. You can try again." },
  checking: {
    title: "We are checking your payment.",
    body: "Something about it did not match, so a person will look at it. Please do not pay again. Keep your order number.",
  },
};

export function PaymentPanel({ code, phone, view, why, payWith, paidWith, onStale }: PaymentPanelProps) {
  const [busy, setBusy] = useState<PaymentMethod | "same" | null>(null);
  const [problem, setProblem] = useState("");

  const pay = async (paymentMethod?: OnlinePaymentMethod) => {
    setBusy(paymentMethod ?? "same");
    setProblem("");
    try {
      const answer = await post(`/orders/${code}/pay`, { phone, ...(paymentMethod ? { paymentMethod } : {}) }, orderPayResponseSchema);
      // Still busy while the browser leaves for the payment page.
      if (answer.ok && answer.value.payment.next !== "NONE" && answer.value.payment.next !== "LATER") {
        return goToPayment(answer.value.payment, code);
      }
      if (answer.ok || answer.problem.code === "NOT_PAYABLE" || answer.problem.code === "PAYMENT_METHOD_UNAVAILABLE") onStale();
      else setProblem(answer.problem.detail ?? "We could not open the payment page. Please try again.");
    } catch {
      setProblem("We could not reach the shop. Please try again.");
    }
    setBusy(null);
  };

  // Only ways that are switched on, and not the one that has just been tried.
  const others = view === "failed" ? payWith.filter((method) => method !== paidWith) : [];

  return (
    <div role={view === "waiting" ? "status" : "alert"} data-payment={view} className="mt-6 rounded-[1.6rem] bg-milk p-5 ring-2 ring-caramel sm:p-7">
      <p className="text-xl font-bold">{TEXT[view].title}</p>
      {why && (
        <p className="mt-2" data-decline>
          {why}
        </p>
      )}
      <p className="mt-2">{TEXT[view].body}</p>
      {view !== "checking" && (
        <button
          type="button"
          onClick={() => void pay()}
          disabled={busy !== null}
          className={`btn mt-5 disabled:opacity-60 ${view === "failed" ? "btn-primary" : "btn-ink"}`}
        >
          {busy === "same" ? "Opening the payment page…" : view === "failed" ? `Try ${paymentLabel(paidWith, "PICKUP")} again` : "Pay now"}
        </button>
      )}
      {others.length > 0 && (
        <div className="mt-5" data-other-ways>
          <p className="font-semibold">Or pay another way:</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {others.map((method) => (
              <button key={method} type="button" onClick={() => void pay(method)} disabled={busy !== null} className="btn btn-ink disabled:opacity-60">
                {busy === method ? "Opening…" : paymentLabel(method, "PICKUP")}
              </button>
            ))}
          </div>
        </div>
      )}
      {problem && <p className="mt-3 font-semibold">{problem}</p>}
    </div>
  );
}
