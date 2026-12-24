import { type ShopStatusResponse, shopStatusResponseSchema } from "@sc/shared";
import { apiGet } from "./client";

/**
 * Whether the shop is taking orders. Kept for half a minute, so the home page
 * stays a static page that refreshes itself rather than one rendered per visitor.
 * Checkout asks the API again, so a label that is a few seconds stale costs nothing.
 */
const STATUS_CACHE = { revalidate: 30, tags: ["shop-status"] };

export function getShopStatus(branch?: string): Promise<ShopStatusResponse> {
  return apiGet("/shop/status", shopStatusResponseSchema, { cache: STATUS_CACHE, query: { branch } });
}

/** What the header shows when the API cannot be reached: open, with no promises. */
export const ASSUME_OPEN: ShopStatusResponse = { isOpen: true, reason: "HOURS", busyEtaMinutes: 0 };
