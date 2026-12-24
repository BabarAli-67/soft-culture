"use client";

import type { ShopStatusResponse } from "@sc/shared";
import { openCart } from "@/components/cart/drawer-state";
import { useCartCount, useCartSubtotal } from "@/lib/cart/hooks";
import { formatPkr } from "@/lib/format";
import { orderNowState } from "./OrderNowButton";

/**
 * The thumb-reach bar on phones. It appears once the hero has scrolled past
 * (decision D-17) and never on checkout, which has its own pay button.
 */
export function BottomBar({ status, show }: { status: ShopStatusResponse; show: boolean }) {
  const count = useCartCount() ?? 0;
  const subtotal = useCartSubtotal() ?? 0;
  const { label, closed } = orderNowState(status);
  const total = subtotal > 0 ? ` · ${formatPkr(subtotal)}` : "";

  return (
    <div
      hidden={!show}
      className="pointer-events-auto fixed inset-x-0 bottom-0 z-10 border-t border-crema/10 bg-espresso/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden"
    >
      {closed ? (
        <span
          role="link"
          aria-disabled="true"
          data-closed="true"
          className="btn flex h-12 w-full cursor-not-allowed items-center justify-center border border-crema/25 text-sm font-bold text-crema opacity-60"
        >
          {label}
        </span>
      ) : (
        /* With something in the cart the bar becomes the way to it; until then
           it still sends the reader down to the menu, as it always has. */
        count > 0 ? (
          <button
            type="button"
            onClick={openCart}
            data-open-cart
            className="btn btn-primary flex h-12 w-full items-center justify-center text-sm"
          >
            Your cart{total}
          </button>
        ) : (
          <a href="#menu" className="btn btn-primary flex h-12 w-full items-center justify-center text-sm">
            {label}
          </a>
        )
      )}
    </div>
  );
}
