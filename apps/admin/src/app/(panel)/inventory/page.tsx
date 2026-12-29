import type { Metadata } from "next";
import { Suspense } from "react";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { InventoryScreen } from "./InventoryScreen";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage() {
  await requireRight("inventory.view");
  return (
    <Allowed permission="inventory.view">
      <Suspense fallback={null}>
        <InventoryScreen />
      </Suspense>
    </Allowed>
  );
}
