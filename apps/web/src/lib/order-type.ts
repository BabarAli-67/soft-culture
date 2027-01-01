"use client";

import { useSyncExternalStore } from "react";

/** A customer's preferred way of ordering, kept in localStorage so the popup
 *  doesn't ask again. Table number is kept too for dine-in convenience. */

export type SavedOrderType =
  | { type: "DELIVERY" }
  | { type: "PICKUP" }
  | { type: "DINE_IN"; tableNumber: number };

const KEY = "sc-order-type";

function read(): SavedOrderType | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedOrderType;
    if (parsed.type === "DINE_IN" && (typeof parsed.tableNumber !== "number" || parsed.tableNumber < 1)) return null;
    if (parsed.type === "DELIVERY" || parsed.type === "PICKUP" || parsed.type === "DINE_IN") return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveOrderType(choice: SavedOrderType): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(choice));
    window.dispatchEvent(new CustomEvent("sc-order-type", { detail: choice }));
  } catch {
    /* no-op */
  }
}

export function clearOrderType(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(KEY);
  window.dispatchEvent(new CustomEvent("sc-order-type", { detail: null }));
}

function subscribe(notify: () => void): () => void {
  window.addEventListener("sc-order-type", notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener("sc-order-type", notify);
    window.removeEventListener("storage", notify);
  };
}

// The snapshot must be referentially stable between reads when the value is
// unchanged. Comparing the serialised form is the simplest way to do that.
const getSnapshot = (): string | null => {
  const value = read();
  return value === null ? null : JSON.stringify(value);
};
const getServerSnapshot = (): string | null => null;

/** Read and subscribe to the saved choice. */
export function useOrderType(): SavedOrderType | null {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return snapshot === null ? null : (JSON.parse(snapshot) as SavedOrderType);
}
