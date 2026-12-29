import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { OrdersScreen } from "./OrdersScreen";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage() {
  await requireRight("orders.view");
  return (
    <Allowed permission="orders.view">
      <OrdersScreen />
    </Allowed>
  );
}
