/** Who may do what: blueprint §5, refined by MASTER_SPEC §7. */

export const ROLES = ["super_admin", "manager", "cashier", "kitchen"] as const;
export type Role = (typeof ROLES)[number];

export type Access = "FULL" | "VIEW" | "NONE";

const everyone = { super_admin: "FULL", manager: "FULL", cashier: "FULL", kitchen: "FULL" } as const;
const managers = { super_admin: "FULL", manager: "FULL", cashier: "NONE", kitchen: "NONE" } as const;
const superAdmin = { super_admin: "FULL", manager: "NONE", cashier: "NONE", kitchen: "NONE" } as const;

/** Blueprint §5, cell for cell. */
export const ACCESS_MATRIX = {
  dashboard: managers,
  orders: { super_admin: "FULL", manager: "FULL", cashier: "FULL", kitchen: "NONE" },
  kds: everyone,
  products: { super_admin: "FULL", manager: "FULL", cashier: "NONE", kitchen: "VIEW" },
  categories: managers,
  inventory: everyone,
  coupons: managers,
  delivery: everyone,
  payments: superAdmin,
  blog: managers,
  settings: superAdmin,
  staff: superAdmin,
  account: everyone,
} as const satisfies Record<string, Record<Role, Access>>;

export type Module = keyof typeof ACCESS_MATRIX;
export const MODULES = Object.keys(ACCESS_MATRIX) as Module[];

/**
 * `view` needs any access to its module; every other action needs FULL. `only`
 * narrows a money or stock action further (MASTER_SPEC §7) and never widens it.
 */
const PERMISSION_RULES = {
  "dashboard.view": {},
  "orders.view": {},
  "orders.create": {},
  "orders.update_status": {},
  "orders.collect_cod": { only: ["super_admin", "manager", "cashier"] },
  "orders.override_status": { only: ["super_admin", "manager"] },
  "orders.cancel": { only: ["super_admin", "manager"] },
  "orders.refund": { only: ["super_admin", "manager"] },
  "kds.view": {},
  "kds.advance": {},
  "kds.undo": {},
  "products.view": {},
  "products.manage": {},
  "categories.view": {},
  "categories.manage": {},
  "inventory.view": {},
  "inventory.wastage": {},
  "inventory.adjust": { only: ["super_admin", "manager"] },
  "inventory.restock": { only: ["super_admin", "manager"] },
  "coupons.view": {},
  "coupons.manage": {},
  "delivery.view": {},
  "delivery.assign": {},
  "delivery.complete": {},
  "delivery.settings": { only: ["super_admin"] },
  "payments.view": {},
  "payments.manage": {},
  "blog.view": {},
  "blog.manage": {},
  "settings.view": {},
  "settings.manage": {},
  "staff.view": {},
  "staff.manage": {},
  "account.view": {},
  "account.manage": {},
} as const satisfies Record<`${Module}.${string}`, { only?: readonly Role[] }>;

export type Permission = keyof typeof PERMISSION_RULES;
export const PERMISSIONS = Object.keys(PERMISSION_RULES) as Permission[];

export function can(role: Role, permission: Permission): boolean {
  const [module, action] = permission.split(".") as [Module, string];
  const access: Access = ACCESS_MATRIX[module][role];
  const { only }: { only?: readonly Role[] } = PERMISSION_RULES[permission];
  if (only && !only.includes(role)) return false;
  return access === "FULL" || (access === "VIEW" && action === "view");
}

export function permissionsOf(role: Role): Permission[] {
  return PERMISSIONS.filter((permission) => can(role, permission));
}
