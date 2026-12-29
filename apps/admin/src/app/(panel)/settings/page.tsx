import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { SettingsScreen } from "./SettingsScreen";

export const metadata: Metadata = { title: "Brand and settings" };

export default async function SettingsPage() {
  await requireRight("settings.view");
  return (
    <Allowed permission="settings.view">
      <SettingsScreen />
    </Allowed>
  );
}
