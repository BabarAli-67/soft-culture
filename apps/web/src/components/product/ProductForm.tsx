"use client";

import { useSearchParams } from "next/navigation";
import { useCartReady } from "@/lib/cart/hooks";
import { useCart } from "@/lib/cart/store";
import { ProductDetail, type ProductDetailProps } from "./ProductDetail";

/**
 * The product form, filled in from a cart line when the customer came here
 * from the drawer's Edit (`?edit=<line key>`). The cart lives in the browser,
 * so this waits for it: until then the drink is shown with nothing chosen,
 * which is also what an open or a stale key gets.
 */
export function ProductForm({ product, ...rest }: Omit<ProductDetailProps, "startFrom">) {
  const editKey = useSearchParams().get("edit");
  const ready = useCartReady();
  const line = useCart((state) => (editKey ? state.lines.find((candidate) => candidate.key === editKey) : undefined));

  if (editKey && !ready) return <ProductDetail product={product} {...rest} />;
  // A remount is what makes the quantity, note and options start from the line.
  return <ProductDetail key={line?.key ?? "new"} product={product} startFrom={line} {...rest} />;
}
