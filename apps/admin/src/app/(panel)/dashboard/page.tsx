import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  await requireRight("dashboard.view");
  return (
    <Allowed permission="dashboard.view">
      <Placeholder title="Dashboard" arrives="SC-4.7">
        The day's takings, orders and low stock at a glance.
      </Placeholder>
    </Allowed>
  );
}
