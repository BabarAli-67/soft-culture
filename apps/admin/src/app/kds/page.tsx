import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { KioskFrame } from "@/components/panel/KioskFrame";
import { requireRight } from "@/lib/guard";
import { KdsBoard } from "./KdsBoard";

export const metadata: Metadata = { title: "Kitchen screen" };

/**
 * The kitchen screen fills the display: no menu, no date filter, nothing to
 * press by accident. It is meant to be left open on a tablet by the machine.
 */
export default async function KdsPage() {
  await requireRight("kds.view");
  return (
    <KioskFrame>
      <Allowed permission="kds.view">
        <KdsBoard />
      </Allowed>
    </KioskFrame>
  );
}
