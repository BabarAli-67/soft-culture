import type { ReactNode } from "react";
import { PanelShell } from "@/components/panel/PanelShell";

/** Every page with the menu beside it. The kitchen screen sits outside this. */
export default function PanelLayout({ children }: { children: ReactNode }) {
  return <PanelShell>{children}</PanelShell>;
}
