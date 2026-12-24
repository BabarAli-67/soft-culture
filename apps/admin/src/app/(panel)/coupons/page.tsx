import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Coupons" };

export default async function CouponsPage() {
  await requireRight("coupons.view");
  return (
    <Allowed permission="coupons.view">
      <Placeholder title="Coupons" arrives="SC-5.2">
        Discount codes and who may use them.
      </Placeholder>
    </Allowed>
  );
}
