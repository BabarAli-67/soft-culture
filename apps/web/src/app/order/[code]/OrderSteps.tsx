import { hasStopped, type OrderStatus, type OrderType, trackSteps } from "@sc/shared";

const LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Waiting for payment",
  PLACED: "Placed",
  PREPARING: "In kitchen",
  READY: "Ready",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  PICKED_UP: "Picked up",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

const time = (at: string) =>
  new Date(at).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" });

interface OrderStepsProps {
  type: OrderType;
  status: OrderStatus;
  /** Every status the order has been through, oldest first. */
  timeline: readonly { status: OrderStatus; at: string }[];
  /** How many more minutes to expect, when there is still something to wait for. */
  etaMinutes?: number;
}

/**
 * The row of steps an order goes through. A step shows the time it happened at as
 * soon as it has, so nobody has to guess whether the page is simply behind.
 */
export function OrderSteps({ type, status, timeline, etaMinutes }: OrderStepsProps) {
  const steps = trackSteps(type);
  const reachedAt = new Map(timeline.map((step) => [step.status, step.at]));
  const stopped = hasStopped(status);
  const now = steps.indexOf(status);

  return (
    <section aria-label="Progress" className="mt-8" data-steps>
      {stopped ? (
        <p role="status" className="rounded-[1.2rem] bg-milk p-4 font-bold ring-1 ring-ink/10" data-stopped>
          {LABEL[status]}
          {reachedAt.get(status) ? ` · ${time(reachedAt.get(status) as string)}` : ""}
        </p>
      ) : (
        <ol className="flex flex-wrap gap-x-2 gap-y-3 sm:flex-nowrap">
          {steps.map((step, index) => {
            const at = reachedAt.get(step);
            const done = at !== undefined;
            const here = index === now;
            return (
              <li
                key={step}
                data-step={step}
                data-state={here ? "now" : done ? "done" : "later"}
                aria-current={here ? "step" : undefined}
                className={`min-w-[7.5rem] flex-1 border-t-4 pt-2 ${done ? "border-ink" : "border-ink/15"}`}
              >
                <p className={`text-sm ${done ? "font-bold" : "text-ink/55"}`}>{LABEL[step]}</p>
                <p className="text-sm text-ink/60">{at ? time(at) : here ? "now" : ""}</p>
              </li>
            );
          })}
        </ol>
      )}

      {etaMinutes !== undefined && !stopped && (
        <p className="mt-4 text-lg" data-eta>
          {etaMinutes === 0 ? (
            <strong>Any moment now.</strong>
          ) : (
            <>
              <strong>About {etaMinutes} minutes</strong> {type === "PICKUP" ? "until it is ready." : "until it reaches you."}
            </>
          )}
        </p>
      )}
    </section>
  );
}
