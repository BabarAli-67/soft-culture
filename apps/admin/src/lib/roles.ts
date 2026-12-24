import type { Role } from "@sc/shared";

/** How a role is written for staff to read. The same words as the seed's labels. */
export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super admin",
  manager: "Manager",
  cashier: "Cashier",
  kitchen: "Kitchen",
};
