import type { Permission } from "@sc/shared";

/**
 * Rights that move money, stock or other people's access. Before one of these
 * is used, the server reads the person's row again instead of trusting a pass
 * that may be up to fifteen minutes old: a sacking, a lock or a change of role
 * must bite at once.
 */
export const SENSITIVE_PERMISSIONS = [
  "orders.collect_cod",
  "orders.override_status",
  "orders.cancel",
  "orders.refund",
  "inventory.adjust",
  "inventory.restock",
  "coupons.manage",
  "payments.view",
  "payments.manage",
  "delivery.settings",
  "settings.manage",
  "staff.view",
  "staff.manage",
] as const satisfies readonly Permission[];

const sensitive = new Set<string>(SENSITIVE_PERMISSIONS);

export const isSensitive = (permission: Permission): boolean => sensitive.has(permission);
