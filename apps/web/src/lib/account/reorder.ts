"use client";

import type { ReorderPlan } from "@sc/shared";
import type { AddResult } from "@/lib/cart/store";
import { useCart } from "@/lib/cart/store";

/**
 * Fills the cart from a reorder plan. Returns one line of counts the caller
 * uses to tell the customer what happened. Problems are left for the caller
 * to render; this function does not touch them.
 */
export function fillCartFromPlan(plan: ReorderPlan): { added: number; full: number } {
  const add = useCart.getState().add;
  let added = 0;
  let full = 0;
  for (const line of plan.lines) {
    const result: AddResult = add(
      {
        productId: line.productId,
        slug: line.productSlug,
        name: line.name,
        imageUrl: line.imageUrl,
        optionIds: [...line.optionIds],
        options: line.options.map((option) => ({ ...option })),
        unitPricePaisa: line.unitPricePaisa,
        note: line.note ?? "",
      },
      line.qty,
    );
    if (result === "CART_FULL") full += 1;
    else added += 1;
  }
  return { added, full };
}

/** One line a problem renders as, for the alert row on the reorder screen. */
export function problemWords(name: string, reason: ReorderPlan["problems"][number]["reason"], detail?: string): string {
  if (reason === "GONE") return `${name} is no longer sold.`;
  if (reason === "SOLD_OUT") return `${name} is sold out.`;
  return `${name}${detail ? ` — ${detail}` : ""}: that choice is no longer offered.`;
}
