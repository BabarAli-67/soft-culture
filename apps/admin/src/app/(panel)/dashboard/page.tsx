import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { DashboardScreen } from "./DashboardScreen";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  await requireRight("dashboard.view");
  return (
    <Allowed permission="dashboard.view">
      <DashboardScreen />
    </Allowed>
  );
}
