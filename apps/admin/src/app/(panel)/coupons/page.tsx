import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { CouponsScreen } from "./CouponsScreen";

export const metadata: Metadata = { title: "Coupons" };

export default async function CouponsPage() {
  await requireRight("coupons.view");
  return (
    <Allowed permission="coupons.view">
      <CouponsScreen />
    </Allowed>
  );
}
