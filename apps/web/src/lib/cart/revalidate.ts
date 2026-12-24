import { type MenuResponse, menuResponseSchema, type Product } from "@sc/shared";
import { apiGet } from "@/lib/api";
import type { CartLine, LineWarning, PriceChange } from "./types";

export interface Revalidation {
  warnings: Record<string, LineWarning>;
  priceChanges: Record<string, PriceChange>;
}

/** The current unit price of a line's drink and options, as the menu has them. */
function unitNow(product: Product, optionIds: readonly string[]): number {
  const chosen = product.groups.flatMap((group) => group.options).filter((option) => optionIds.includes(option.id));
  return product.basePricePaisa + chosen.reduce((sum, option) => sum + option.pricePaisa, 0);
}

/**
 * Checks what is in the cart against the menu as it stands. A drink that has
 * left the menu, sold out, or lost one of the options it was ordered with is
 * flagged and left out of the subtotal; a price that has moved is shown as it
 * was and as it is, for the customer to accept (SC-2.7, AC-2.7-3).
 *
 * Nothing is removed on the customer's behalf: a cart they filled is theirs,
 * and a drink coming back into stock should still be waiting for them.
 */
export function revalidate(lines: readonly CartLine[], menu: MenuResponse): Revalidation {
  const products = new Map<string, Product>();
  for (const category of menu.categories) for (const product of category.products) products.set(product.id, product);

  const warnings: Record<string, LineWarning> = {};
  const priceChanges: Record<string, PriceChange> = {};

  for (const line of lines) {
    const product = products.get(line.productId);
    if (!product) {
      warnings[line.key] = { kind: "GONE", detail: "No longer on the menu" };
      continue;
    }
    if (product.soldOut) {
      warnings[line.key] = { kind: "SOLD_OUT", detail: "Sold out today" };
      continue;
    }

    const available = new Set(
      product.groups.flatMap((group) => group.options).filter((option) => option.isAvailable).map((option) => option.id),
    );
    const missing = line.optionIds.filter((id) => !available.has(id));
    if (missing.length > 0) {
      const names = line.options.filter((option) => missing.includes(option.id)).map((option) => option.name);
      warnings[line.key] = { kind: "OPTION_GONE", detail: `${names.join(", ") || "An add-on"} is unavailable` };
      continue;
    }

    const now = unitNow(product, line.optionIds);
    if (now !== line.unitPricePaisa) priceChanges[line.key] = { fromPaisa: line.unitPricePaisa, toPaisa: now };
  }

  return { warnings, priceChanges };
}

/**
 * The menu as it is this second. The catalogue is sent with a long shared
 * cache life, which is right for the pages but wrong here: the whole point of
 * this read is to catch what has changed since the cart was filled, so it is
 * asked for under a one-off address that no cache can answer.
 */
export const freshMenu = (): Promise<MenuResponse> =>
  apiGet("/menu", menuResponseSchema, { query: { fresh: String(Date.now()) } });
