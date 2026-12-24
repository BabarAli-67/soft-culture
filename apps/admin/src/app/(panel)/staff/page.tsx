import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Staff and roles" };

export default async function StaffPage() {
  await requireRight("staff.view");
  return (
    <Allowed permission="staff.view">
      <Placeholder title="Staff and roles" arrives="SC-4.7">
        Who works here and what each role may do.
      </Placeholder>
    </Allowed>
  );
}
