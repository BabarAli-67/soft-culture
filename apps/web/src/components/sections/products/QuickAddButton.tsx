"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Product } from "@sc/shared";
import { useCart } from "@/lib/cart/store";
import { needsChoosing } from "./featured";

/**
 * The + on a card. A drink with nothing to choose goes straight in; one with a
 * required choice opens its page instead, where the options live (SC-2.6).
 */
export function QuickAddButton({ product, href }: { product: Product; href: string }) {
  const router = useRouter();
  const [added, setAdded] = useState(false);
  const choose = needsChoosing(product);

  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(false), 2000);
    return () => clearTimeout(timer);
  }, [added]);

  if (product.soldOut) return null;

  const label = choose ? `Choose options for ${product.name}` : `Add ${product.name} to your cart`;

  return (
    <>
      <button
        type="button"
        title={choose ? "Pick your options" : "Add to cart"}
        aria-label={label}
        onClick={() => {
          if (choose) {
            router.push(href);
            return;
          }
          useCart.getState().add({
            productId: product.id,
            slug: product.slug,
            name: product.name,
            imageUrl: product.imageUrl,
            optionIds: [],
            options: [],
            unitPricePaisa: product.basePricePaisa,
            note: "",
          });
          setAdded(true);
        }}
        className="relative z-10 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-crema transition-transform duration-300 hover:scale-105 hover:bg-mocha"
      >
        <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          {added ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M12 5v14M5 12h14" />}
        </svg>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {added ? `${product.name} added to your cart` : ""}
      </span>
    </>
  );
}
