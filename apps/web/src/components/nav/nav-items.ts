import type { ShopStatusResponse } from "@sc/shared";

/** One link in the primary navigation, with the route already known to exist. */
export interface NavItem {
  label: string;
  href: string;
}

/** Everything the interactive header needs, worked out on the server. */
export interface NavData {
  items: NavItem[];
  status: ShopStatusResponse;
}
