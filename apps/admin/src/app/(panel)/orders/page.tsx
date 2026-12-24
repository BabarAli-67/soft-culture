import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage() {
  await requireRight("orders.view");
  return (
    <Allowed permission="orders.view">
      <Placeholder title="Orders" arrives="SC-4.3">
        Every order, with its status and who it is for.
      </Placeholder>
    </Allowed>
  );
}
