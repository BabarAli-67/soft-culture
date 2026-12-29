"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { clampQty, countOf, lineKey, MAX_LINES, MAX_PER_LINE, subtotalOf, tidyNote } from "./line";
import type { CartLine, CartState, LineWarning, PriceChange } from "./types";

/** Shared since . A change of shape must change the number. */
export const KEY = "sc.cart.v1";
const VERSION = 2;

export type AddResult = "ADDED" | "MERGED" | "CART_FULL" | "LINE_FULL";

export interface CartActions {
  add: (line: Omit<CartLine, "key" | "qty">, qty?: number) => AddResult;
  /** Puts `line` in place of the line with `replaceKey`, merging if it lands on another. */
  replace: (replaceKey: string, line: Omit<CartLine, "key" | "qty">, qty?: number) => AddResult;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  noteChecked: (warnings: Record<string, LineWarning>, priceChanges: Record<string, PriceChange>) => void;
  acknowledge: () => void;
  /** Hold a typed code, or forget it. What it is worth is the server's business. */
  setCoupon: (code: string | null) => void;
}

const EMPTY: CartState = { version: VERSION, lines: [], warnings: {}, priceChanges: {}, acknowledged: [], couponCode: null };

const isLine = (value: unknown): value is CartLine => {
  if (!value || typeof value !== "object") return false;
  const line = value as Record<string, unknown>;
  return (
    typeof line.productId === "string" &&
    typeof line.slug === "string" &&
    typeof line.name === "string" &&
    Array.isArray(line.optionIds) &&
    line.optionIds.every((id) => typeof id === "string") &&
    Number.isInteger(line.unitPricePaisa) &&
    (line.unitPricePaisa as number) >= 0 &&
    Number.isInteger(line.qty) &&
    (line.qty as number) >= 1
  );
};

/**
 * Anything that is not a cart we recognise becomes an empty cart. A stored cart
 * is the visitor's own data, but it is still only a string in their browser:
 * half-written JSON, another site's key, or a shape from a future version all
 * have to leave the shop standing (AC-2.7-4).
 */
export function reviveLines(held: unknown): CartLine[] {
  if (!held || typeof held !== "object" || !Array.isArray((held as { lines?: unknown }).lines)) return [];
  const lines = (held as { lines: unknown[] }).lines.filter(isLine).slice(0, MAX_LINES);
  return lines.map((line) => ({
    ...line,
    note: tidyNote(typeof line.note === "string" ? line.note : ""),
    optionIds: [...line.optionIds].sort(),
    options: Array.isArray(line.options) ? line.options : [],
    qty: clampQty(line.qty),
    key: lineKey(line.productId, line.optionIds, typeof line.note === "string" ? line.note : ""),
  }));
}

/**
 * Carries a cart written before this version forward. Version 1 held only a
 * count and a total, with nothing to say what was in it, so the honest answer
 * is an empty cart rather than a line nobody ordered.
 */
export function migrateCart(held: unknown, from: number): CartState {
  if (from >= VERSION) {
    const code = (held as { couponCode?: unknown })?.couponCode;
    return { ...EMPTY, lines: reviveLines(held), couponCode: typeof code === "string" ? code : null };
  }
  return EMPTY;
}

function merge(lines: CartLine[], incoming: CartLine): { lines: CartLine[]; result: AddResult } {
  const at = lines.findIndex((line) => line.key === incoming.key);
  if (at >= 0) {
    const existing = lines[at]!;
    const wanted = existing.qty + incoming.qty;
    const next = [...lines];
    next[at] = { ...existing, qty: Math.min(MAX_PER_LINE, wanted) };
    return { lines: next, result: wanted > MAX_PER_LINE ? "LINE_FULL" : "MERGED" };
  }
  if (lines.length >= MAX_LINES) return { lines, result: "CART_FULL" };
  return { lines: [...lines, incoming], result: "ADDED" };
}

const build = (line: Omit<CartLine, "key" | "qty">, qty: number): CartLine => {
  const note = tidyNote(line.note);
  const optionIds = [...line.optionIds].sort();
  return { ...line, note, optionIds, qty: clampQty(qty), key: lineKey(line.productId, optionIds, note) };
};

/**
 * The cart. Kept in localStorage so it survives a reload, and read back by
 * every tab through the storage event. If storage refuses — private browsing,
 * a full disk — the cart lives in memory for this page and nothing breaks.
 */
export const useCart = create<CartState & CartActions>()(
  persist(
    (set, get) => ({
      ...EMPTY,

      add(line, qty = 1) {
        const { lines, result } = merge(get().lines, build(line, qty));
        set({ lines });
        return result;
      },

      replace(replaceKey, line, qty = 1) {
        const without = get().lines.filter((existing) => existing.key !== replaceKey);
        const { lines, result } = merge(without, build(line, qty));
        set({ lines });
        return result;
      },

      setQty(key, qty) {
        set({ lines: get().lines.map((line) => (line.key === key ? { ...line, qty: clampQty(qty) } : line)) });
      },

      remove(key) {
        set({ lines: get().lines.filter((line) => line.key !== key) });
      },

      clear: () => set({ ...EMPTY }),

      setCoupon: (code) => set({ couponCode: code }),

      noteChecked(warnings, priceChanges) {
        set({ warnings, priceChanges });
      },

      /**
       * The customer has seen that a price moved and carries on. The new price
       * becomes the line's price, so what the cart shows is what the shop will
       * charge; the server prices the order again at checkout either way.
       */
      acknowledge() {
        const moved = get().priceChanges;
        set({
          lines: get().lines.map((line) => (moved[line.key] ? { ...line, unitPricePaisa: moved[line.key]!.toPaisa } : line)),
          acknowledged: Object.keys(moved),
          priceChanges: {},
        });
      },
    }),
    {
      name: KEY,
      version: VERSION,
      // A refusal from localStorage must not take the shop down with it.
      storage: createJSONStorage(() => {
        try {
          const probe = "sc.probe";
          window.localStorage.setItem(probe, "1");
          window.localStorage.removeItem(probe);
          return window.localStorage;
        } catch {
          return memoryStorage();
        }
      }),
      migrate: (held, from) => migrateCart(held, from),
      // Only the cart itself is worth keeping; a warning is about one moment.
      partialize: (state) => ({ version: state.version, lines: state.lines, acknowledged: state.acknowledged, couponCode: state.couponCode }),
      merge: (held, current) => ({
        ...current,
        ...EMPTY,
        lines: reviveLines(held),
        couponCode: typeof (held as { couponCode?: unknown })?.couponCode === "string" ? (held as { couponCode: string }).couponCode : null,
      }),
    },
  ),
);

/** A stand-in that behaves like localStorage and forgets everything on reload. */
function memoryStorage(): Storage {
  const held = new Map<string, string>();
  return {
    get length() {
      return held.size;
    },
    clear: () => held.clear(),
    getItem: (key) => held.get(key) ?? null,
    key: (index) => [...held.keys()][index] ?? null,
    removeItem: (key) => void held.delete(key),
    setItem: (key, value) => void held.set(key, value),
  };
}

export const cartCount = (state: CartState): number => countOf(state.lines);
export const cartSubtotal = (state: CartState): number => subtotalOf(state.lines, state.warnings);
