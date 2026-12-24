import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Delivery and riders" };

export default async function DeliveryPage() {
  await requireRight("delivery.view");
  return (
    <Allowed permission="delivery.view">
      <Placeholder title="Delivery and riders" arrives="SC-5.5">
        Who is out on a delivery, and what is waiting to go.
      </Placeholder>
    </Allowed>
  );
}
