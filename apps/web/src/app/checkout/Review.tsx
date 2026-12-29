import type { CartQuoteResponse, OrderType } from "@sc/shared";
import { openCart } from "@/components/cart/drawer-state";
import { useCart } from "@/lib/cart/store";
import { formatPkr } from "@/lib/format";
import type { QuoteResult } from "./use-quote";

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? "border-t border-ink/15 pt-3 text-xl font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Lines({ quote }: { quote: CartQuoteResponse }) {
  return (
    <ul className="divide-y divide-ink/10">
      {quote.lines.map((line, index) => {
        const change = quote.changes.find((candidate) => candidate.line === index);
        return (
          <li key={`${line.productId}-${index}`} className="flex justify-between gap-4 py-3">
            <div className="min-w-0">
              <p className="font-bold break-words">
                {line.qty} × {line.name}
              </p>
              {line.options.length > 0 && <p className="text-sm text-ink/70">{line.options.map((option) => option.name).join(", ")}</p>}
              {line.note && <p className="text-sm break-words text-ink/70">“{line.note}”</p>}
              {change && (
                <p className="text-sm font-semibold text-mocha">
                  Now {formatPkr(change.toPaisa)} each, was {formatPkr(change.fromPaisa)}
                </p>
              )}
            </div>
            <p className="shrink-0 font-semibold">{formatPkr(line.lineTotalPaisa)}</p>
          </li>
        );
      })}
    </ul>
  );
}

interface ReviewProps {
  result: QuoteResult;
  type: OrderType;
  /** Delivery is chosen but there is no pin yet, so the prices leave the fee out. */
  needsPin: boolean;
  etaMinutes: number;
  onPickup: () => void;
  onRetry: () => void;
  /** Drops a code the server refused, so the order can go through without it. */
  onDropCoupon?: () => void;
}

/** The order as the shop will charge it. No price here is worked out in the browser. */
export function Review({ result, type, needsPin, etaMinutes, onPickup, onRetry, onDropCoupon }: ReviewProps) {
  const pickup = (
    <button type="button" onClick={onPickup} className="mt-3 font-bold underline underline-offset-4">
      Switch to pickup
    </button>
  );

  return (
    <section aria-labelledby="sc-review" aria-busy={result.kind === "loading"} data-review={result.kind}>
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <h2 id="sc-review" className="text-2xl font-bold">
          Your order
        </h2>
        <button type="button" onClick={openCart} className="py-2 text-sm font-bold underline underline-offset-4">
          Edit cart
        </button>
      </div>

      {result.kind === "loading" && <p className="py-6 text-ink/70">Checking today&apos;s prices…</p>}

      {result.kind === "offline" && (
        <div role="alert" className="py-4">
          <p className="font-semibold">We could not reach the shop to check the prices.</p>
          <button type="button" onClick={onRetry} className="mt-3 font-bold underline underline-offset-4">
            Try again
          </button>
        </div>
      )}

      {result.kind === "too-far" && (
        <div role="alert" data-too-far className="my-3 rounded-2xl bg-crema p-4">
          <p className="font-bold">That is too far for us.</p>
          <p className="mt-1">
            It is {result.distanceKm.toFixed(1)} km away and we deliver up to {result.maxRadiusKm} km. Pickup still works.
          </p>
          {pickup}
        </div>
      )}

      {result.kind === "refused" && (
        <div role="alert" className="my-3 rounded-2xl bg-crema p-4">
          {result.problem.unavailable ? (
            <>
              <p className="font-bold">Some drinks are not available right now.</p>
              <ul className="mt-2 space-y-3">
                {result.problem.unavailable.map(({ line, name, detail }) => (
                  <li key={line}>
                    <p>
                      {name ?? "A drink"}: {detail}
                    </p>
                    <button
                      type="button"
                      onClick={() => useCart.getState().remove(result.lineKeys[line] ?? "")}
                      className="font-bold underline underline-offset-4"
                    >
                      Take it out of my order
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="font-bold">{result.problem.detail ?? "We could not price this order."}</p>
              {type === "DELIVERY" && pickup}
            </>
          )}
        </div>
      )}

      {result.kind === "ready" && (
        <>
          <Lines quote={result.quote} />
          <dl className="mt-3 space-y-2 border-t border-ink/15 pt-3">
            <Row label="Drinks" value={formatPkr(result.quote.subtotalPaisa)} />
            {result.quote.discountPaisa > 0 && (
              <Row
                label={result.quote.coupon?.ok === true ? `Discount, ${result.quote.coupon.code}` : "Discount"}
                value={`− ${formatPkr(result.quote.discountPaisa)}`}
              />
            )}
            {type === "DELIVERY" && (
              <Row
                label={result.distanceKm === undefined ? "Delivery" : `Delivery, ${result.distanceKm.toFixed(1)} km`}
                value={needsPin ? "Set your pin first" : result.quote.deliveryFeePaisa === 0 ? "Free" : formatPkr(result.quote.deliveryFeePaisa)}
              />
            )}
            {result.quote.taxPaisa > 0 && !needsPin && <Row label="Tax" value={formatPkr(result.quote.taxPaisa)} />}
            {!needsPin && <Row strong label="Total" value={formatPkr(result.quote.totalPaisa)} />}
          </dl>
          {result.quote.coupon?.ok === false && (
            <p role="status" className="mt-3 rounded-2xl bg-milk px-4 py-3 text-sm text-mocha">
              {result.quote.coupon.code}: {result.quote.coupon.says}{" "}
              {onDropCoupon === undefined ? null : (
                <button type="button" onClick={onDropCoupon} className="underline underline-offset-2">
                  Take it off
                </button>
              )}
            </p>
          )}
          {result.quote.coupon?.ok === true && result.quote.coupon.deliveryOffPaisa > 0 && (
            <p role="status" className="mt-3 text-sm text-ink/70">
              {result.quote.coupon.code}: {result.quote.coupon.says}
            </p>
          )}

          {etaMinutes > 0 && (
            <p className="mt-3 text-sm text-ink/70">
              {type === "PICKUP" ? `Ready in about ${etaMinutes} minutes.` : `Leaves the shop in about ${etaMinutes} minutes.`}
            </p>
          )}
        </>
      )}
    </section>
  );
}
