"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the cart drawer is showing. Kept outside React so the header button,
 * the bottom bar and the drawer itself all speak to one thing.
 */
let showing = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function openCart(): void {
  if (showing) return;
  showing = true;
  tell();
}

export function closeCart(): void {
  if (!showing) return;
  showing = false;
  tell();
}

export const useCartOpen = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => showing,
    () => false,
  );
