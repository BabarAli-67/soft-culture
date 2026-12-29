import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { ProductsScreen } from "./ProductsScreen";

export const metadata: Metadata = { title: "Products" };

export default async function ProductsPage() {
  await requireRight("products.view");
  return (
    <Allowed permission="products.view">
      <ProductsScreen />
    </Allowed>
  );
}
