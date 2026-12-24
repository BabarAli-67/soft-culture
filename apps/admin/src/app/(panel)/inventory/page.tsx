import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage() {
  await requireRight("inventory.view");
  return (
    <Allowed permission="inventory.view">
      <Placeholder title="Inventory" arrives="SC-4.6">
        What is in stock, what was used, and what ran out.
      </Placeholder>
    </Allowed>
  );
}
