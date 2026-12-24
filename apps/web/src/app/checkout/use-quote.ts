import { type CartQuoteResponse, cartQuoteResponseSchema, deliveryQuoteResponseSchema } from "@sc/shared";
import { useEffect, useMemo, useState } from "react";
import type { CartLine } from "@/lib/cart/types";
import { post, type Problem } from "./api";
import type { Point } from "./details";

export type QuoteResult =
  | { kind: "loading" }
  | { kind: "ready"; quote: CartQuoteResponse; distanceKm?: number }
  | { kind: "too-far"; distanceKm: number; maxRadiusKm: number }
  | { kind: "refused"; problem: Problem; lineKeys: string[] }
  | { kind: "offline" };

export type QuoteFulfilment = { type: "PICKUP" } | ({ type: "DELIVERY" } & Point);

export const requestLines = (lines: readonly CartLine[]) =>
  lines.map(({ productId, optionIds, qty, note, unitPricePaisa }) => ({
    ...{ productId, optionIds, qty, seenUnitPricePaisa: unitPricePaisa },
    ...(note ? { note } : {}),
  }));

/** Long enough to skip the steps in between when someone taps + a few times. */
const PAUSE = 250;

async function ask(lines: readonly CartLine[], fulfilment: QuoteFulfilment, signal: AbortSignal): Promise<QuoteResult> {
  const lineKeys = lines.map((line) => line.key);
  let distanceKm: number | undefined;
  if (fulfilment.type === "DELIVERY") {
    const { lat, lng } = fulfilment;
    const delivery = await post("/delivery/quote", { lat, lng }, deliveryQuoteResponseSchema, { signal });
    if (!delivery.ok) return { kind: "refused", problem: delivery.problem, lineKeys };
    ({ distanceKm } = delivery.value);
    if (!delivery.value.inRange) return { kind: "too-far", distanceKm, maxRadiusKm: delivery.value.maxRadiusKm };
  }
  const cart = await post("/cart/quote", { lines: requestLines(lines), fulfilment }, cartQuoteResponseSchema, { signal });
  if (!cart.ok) return { kind: "refused", problem: cart.problem, lineKeys };
  return { kind: "ready", quote: cart.value, distanceKm };
}

/**
 * The server's prices for this cart, asked for again whenever the cart changes,
 * in this tab or another, or the address does.
 */
export function useQuote(lines: readonly CartLine[], fulfilment: QuoteFulfilment) {
  const [tries, setTries] = useState(0);
  const [held, setHeld] = useState<{ id: string; result: QuoteResult } | null>(null);
  const id = useMemo(() => JSON.stringify([requestLines(lines), fulfilment, tries]), [lines, fulfilment, tries]);

  useEffect(() => {
    if (lines.length === 0) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      ask(lines, fulfilment, stop.signal)
        .catch((): QuoteResult => ({ kind: "offline" }))
        .then((result) => {
          if (!stop.signal.aborted) setHeld({ id, result });
        });
    }, PAUSE);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
    // `id` stands for the lines and the fulfilment: the same content is not asked for twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return {
    id,
    result: held?.id === id ? held.result : ({ kind: "loading" } as const),
    retry: () => setTries((count) => count + 1),
    /** Puts in what the order request found out, which is newer than our own answer. */
    replace: (result: QuoteResult) => setHeld({ id, result }),
  };
}
