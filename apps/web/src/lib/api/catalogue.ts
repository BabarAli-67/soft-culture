import { type MenuResponse, menuResponseSchema, type ProductResponse, productResponseSchema } from "@sc/shared";
import { apiGet } from "./client";

/** Every visible category with its products. Cached for a minute, tagged "menu". */
export function getMenu(branch?: string): Promise<MenuResponse> {
  return apiGet("/menu", menuResponseSchema, { query: { branch } });
}

/** One product. A slug the shop has retired answers 301, which fetch follows. */
export function getProduct(slug: string, branch?: string): Promise<ProductResponse> {
  return apiGet(`/products/${encodeURIComponent(slug)}`, productResponseSchema, { query: { branch } });
}
