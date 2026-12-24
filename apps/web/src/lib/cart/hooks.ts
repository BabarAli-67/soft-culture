"use client";

import { useSyncExternalStore } from "react";
import { cartCount, cartSubtotal, KEY, useCart } from "./store";

/**
 * Another tab changed the cart. zustand's persist writes but does not listen,
 * so this is what keeps two tabs in step (AC-2.7-1). Attached once, as soon as
 * this module reaches the browser.
 */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== null && event.key !== KEY) return;
    void useCart.persist.rehydrate();
  });
}

/**
 * True once the browser has taken the cart over. The built HTML is the same for
 * every visitor, so it must not contain anyone's cart: everything that reads
 * the cart waits for this, and renders the empty state until then.
 */
export function useCartReady(): boolean {
  return useSyncExternalStore(
    (listener) => useCart.persist.onFinishHydration(listener),
    () => useCart.persist.hasHydrated(),
    () => false,
  );
}

/** How many drinks are in the cart, or null until the browser has it. */
export function useCartCount(): number | null {
  const ready = useCartReady();
  const count = useCart(cartCount);
  return ready ? count : null;
}

/** What the cart comes to, leaving out anything flagged, or null before hydration. */
export function useCartSubtotal(): number | null {
  const ready = useCartReady();
  const subtotal = useCart(cartSubtotal);
  return ready ? subtotal : null;
}
