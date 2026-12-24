import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Brand and settings" };

export default async function SettingsPage() {
  await requireRight("settings.view");
  return (
    <Allowed permission="settings.view">
      <Placeholder title="Brand and settings" arrives="SC-4.7">
        Opening hours, delivery, payment methods and the brand.
      </Placeholder>
    </Allowed>
  );
}
