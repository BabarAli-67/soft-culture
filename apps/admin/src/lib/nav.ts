import { can, type Permission, type Role } from "@sc/shared";

/**
 * The side menu, grouped as the blueprint draws it. Each entry names the right
 * that opens it, which is the same right the API asks for. No icons here: this
 * file is also read by proxy.ts, which runs before the page and has no need of
 * them.
 */
export interface NavItem {
  label: string;
  href: string;
  permission: Permission;
  /** The kitchen screen fills the whole display, with no menu beside it. */
  kiosk?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Running the shop",
    items: [
      { label: "Dashboard", href: "/dashboard", permission: "dashboard.view" },
      { label: "Orders", href: "/orders", permission: "orders.view" },
      { label: "Kitchen screen", href: "/kds", permission: "kds.view", kiosk: true },
      { label: "Delivery and riders", href: "/delivery", permission: "delivery.view" },
    ],
  },
  {
    label: "Menu and stock",
    items: [
      { label: "Products", href: "/products", permission: "products.view" },
      { label: "Categories", href: "/categories", permission: "categories.view" },
      { label: "Inventory", href: "/inventory", permission: "inventory.view" },
    ],
  },
  {
    label: "Money and marketing",
    items: [
      { label: "Payments and expenses", href: "/payments", permission: "payments.view" },
      { label: "Coupons", href: "/coupons", permission: "coupons.view" },
      { label: "Blog", href: "/blog", permission: "blog.view" },
    ],
  },
  {
    label: "System and people",
    items: [
      { label: "Brand and settings", href: "/settings", permission: "settings.view" },
      { label: "Staff and roles", href: "/staff", permission: "staff.view" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap(({ items }) => items);

/** What a role may see in the menu, group by group, with empty groups dropped. */
export function navFor(permissions: readonly Permission[]): NavGroup[] {
  const held = new Set(permissions);
  return NAV_GROUPS.map(({ label, items }) => ({ label, items: items.filter(({ permission }) => held.has(permission)) })).filter(
    ({ items }) => items.length > 0,
  );
}

/** The right a path needs, or null for a path that is not a module page. */
export function permissionForPath(pathname: string): Permission | null {
  const match = NAV_ITEMS.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
  return match?.permission ?? null;
}

/** Whether a role may open a path at all. Used for the menu and by proxy.ts. */
export function roleMayOpen(role: Role, pathname: string): boolean {
  const permission = permissionForPath(pathname);
  return permission === null || can(role, permission);
}

/** Where someone lands after signing in: the first thing their role may open. */
export function firstPageFor(permissions: readonly Permission[]): string {
  const held = new Set(permissions);
  return NAV_ITEMS.find(({ permission }) => held.has(permission))?.href ?? "/no-access";
}
