import { RouteScrollReset } from "@/components/RouteScrollReset";
import { NavBar } from "@/components/nav/NavBar";
import type { NavItem } from "@/components/nav/nav-items";
import { SITE } from "@/content/site";
import { ASSUME_OPEN, getShopStatus } from "@/lib/api";
import { FLAGS } from "@/lib/flags";

/**
 * Reads the shop's state on the server, then hands it to the interactive bar.
 * A link whose page does not exist yet is left out, so the header never points
 * at a 404 (AC-2.3-4); the flags in src/lib/flags.ts decide.
 */
export async function SiteHeader() {
  const items: NavItem[] = SITE.nav
    .filter((item) => !("flag" in item) || FLAGS[item.flag])
    .map(({ label, href }) => ({ label, href }));

  // The shop being unreachable must not take the site down with it: the header
  // then assumes open, and checkout asks the API again before taking an order.
  const status = await getShopStatus().catch(() => ASSUME_OPEN);

  return (
    <>
      <NavBar items={items} status={status} />
      <RouteScrollReset />
    </>
  );
}
