"use client";

import { useEffect, useState } from "react";
import type { UpsellSuggestion } from "@sc/shared";
import { useCart } from "@/lib/cart/store";
import { apiOrigin } from "@/lib/env";

type Seen = Set<string>;

/** Listens for `sc:upsell`, asks the API for a suggestion, and offers it once
 *  per Add to Cart. Dismissing or accepting both close it (AC-5.4-3). */
export function UpsellModal() {
  const [suggestion, setSuggestion] = useState<UpsellSuggestion | null>(null);
  const [seen] = useState<Seen>(() => new Set());

  useEffect(() => {
    const handler = async (event: Event) => {
      const detail = (event as CustomEvent).detail as { productId?: string } | undefined;
      const productId = detail?.productId;
      if (!productId || seen.has(productId)) return;
      seen.add(productId);
      try {
        const response = await fetch(`${apiOrigin()}/v1/upsell/suggest?productId=${encodeURIComponent(productId)}`);
        if (!response.ok) return;
        const data = (await response.json()) as { suggestions: UpsellSuggestion[] };
        const first = data.suggestions[0];
        if (first) setSuggestion(first);
      } catch {
        // Silent: an upsell suggestion is a nice-to-have, never a blocker.
      }
    };
    window.addEventListener("sc:upsell", handler);
    return () => window.removeEventListener("sc:upsell", handler);
  }, [seen]);

  if (!suggestion) return null;

  const accept = () => {
    useCart.getState().add({
      productId: suggestion.product.id,
      slug: suggestion.product.slug,
      name: suggestion.product.name,
      imageUrl: suggestion.product.imageUrl,
      optionIds: [],
      options: [],
      unitPricePaisa: suggestion.pricePaisa,
      note: "",
    });
    setSuggestion(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-4 sm:items-center" role="dialog" aria-labelledby="sc-upsell-title">
      <div className="w-full max-w-sm rounded-2xl bg-cream p-5 shadow-lg">
        <h2 id="sc-upsell-title" className="text-lg font-semibold text-ink">Add a {suggestion.product.name}?</h2>
        <p className="mt-1 text-sm text-ink/80">Offer price: Rs {(suggestion.pricePaisa / 100).toLocaleString()}</p>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={accept} className="flex-1 rounded-full bg-ink px-4 py-2 text-sm font-medium text-cream">Add it</button>
          <button type="button" onClick={() => setSuggestion(null)} className="flex-1 rounded-full border border-ink/20 px-4 py-2 text-sm text-ink">No thanks</button>
        </div>
      </div>
    </div>
  );
}
