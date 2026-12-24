import type { Metadata } from "next";
import Link from "next/link";
import { Allowed } from "@/components/panel/Allowed";
import { KioskFrame } from "@/components/panel/KioskFrame";
import { requireRight } from "@/lib/guard";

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
        <div className="kiosk flex flex-col gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">Kitchen screen</h1>
          <p className="text-muted-foreground">
            The tickets themselves arrive in SC-4.4. This screen already fills the display on purpose: no menu beside it, so nothing is pressed by mistake
            during a rush.
          </p>
          <p>
            <Link href="/" className="font-medium text-primary underline underline-offset-4">
              Back to the panel
            </Link>
          </p>
        </div>
      </Allowed>
    </KioskFrame>
  );
}
