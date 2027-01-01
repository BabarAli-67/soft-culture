import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { DeliveryScreen } from "./DeliveryScreen";

export const metadata: Metadata = { title: "Delivery and riders" };

export default async function DeliveryPage() {
  await requireRight("delivery.view");
  return (
    <Allowed permission="delivery.view">
      <DeliveryScreen />
    </Allowed>
  );
}
