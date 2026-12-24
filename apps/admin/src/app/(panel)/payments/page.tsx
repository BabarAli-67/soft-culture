import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Payments and expenses" };

export default async function PaymentsPage() {
  await requireRight("payments.view");
  return (
    <Allowed permission="payments.view">
      <Placeholder title="Payments and expenses" arrives="SC-5.1">
        What came in, what went out, and what is still to settle.
      </Placeholder>
    </Allowed>
  );
}
