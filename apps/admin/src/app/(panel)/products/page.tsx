import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Products" };

export default async function ProductsPage() {
  await requireRight("products.view");
  return (
    <Allowed permission="products.view">
      <Placeholder title="Products" arrives="SC-4.5">
        The drinks and food on the menu, with their prices.
      </Placeholder>
    </Allowed>
  );
}
