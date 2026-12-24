import { notFound } from "next/navigation";
import type { ProductResponse } from "@sc/shared";
import { ApiError, ASSUME_OPEN, getProduct, getShopStatus } from "@/lib/api";
import { orderNowState } from "@/components/nav/OrderNowButton";

export interface ProductView {
  product: ProductResponse;
  /** The Add button's label while the shop is shut; undefined while it is open. */
  closedLabel?: string;
}

/**
 * The product and whether it can be ordered right now. A slug the shop has
 * retired answers 404, which becomes the not-found page with its way back to
 * the menu; anything else is a real failure and is left to the error boundary.
 */
export async function loadProduct(slug: string): Promise<ProductView> {
  const [product, status] = await Promise.all([
    getProduct(slug).catch((error: unknown) => {
      if (error instanceof ApiError && (error.status === 404 || error.status === 410)) notFound();
      throw error;
    }),
    getShopStatus().catch(() => ASSUME_OPEN),
  ]);
  const { label, closed } = orderNowState(status);
  return { product, closedLabel: closed ? label : undefined };
}
