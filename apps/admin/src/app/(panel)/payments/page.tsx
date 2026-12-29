import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { PaymentsScreen } from "./PaymentsScreen";

export const metadata: Metadata = { title: "Payments and expenses" };

export default async function PaymentsPage() {
  await requireRight("payments.view");
  return (
    <Allowed permission="payments.view">
      <PaymentsScreen />
    </Allowed>
  );
}
