import { MAX_QTY_PER_LINE } from "@sc/shared";
import type { CartLine } from "./types";

export const MAX_PER_LINE = MAX_QTY_PER_LINE;
export const MAX_LINES = 50;
export const MAX_NOTE = 140;

/** A note as it is stored and compared: trimmed, squeezed, and capped. */
export const tidyNote = (note: string): string => note.trim().replace(/\s+/g, " ").slice(0, MAX_NOTE);

/**
 * What makes two orders the same order. The same drink with the same options
 * and the same note is one line with a larger quantity; change any of the
 * three and it becomes a line of its own.
 */
export const lineKey = (productId: string, optionIds: readonly string[], note: string): string =>
  [productId, [...optionIds].sort().join("+"), tidyNote(note)].join("|");

export const clampQty = (qty: number): number => Math.min(Math.max(1, Math.trunc(qty) || 1), MAX_PER_LINE);

export const lineTotal = (line: CartLine): number => line.unitPricePaisa * line.qty;

/** What the cart comes to, leaving out anything the menu no longer offers. */
export function subtotalOf(lines: readonly CartLine[], warnings: Readonly<Record<string, unknown>> = {}): number {
  return lines.reduce((total, line) => (warnings[line.key] ? total : total + lineTotal(line)), 0);
}

export const countOf = (lines: readonly CartLine[]): number => lines.reduce((n, line) => n + line.qty, 0);
