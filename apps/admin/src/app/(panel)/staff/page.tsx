import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { StaffScreen } from "./StaffScreen";

export const metadata: Metadata = { title: "Staff and roles" };

export default async function StaffPage() {
  await requireRight("staff.view");
  return (
    <Allowed permission="staff.view">
      <StaffScreen />
    </Allowed>
  );
}
