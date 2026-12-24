import { describe, expect, test } from "vitest";
import { ACCESS_MATRIX, can, type Module, MODULES, type Permission, PERMISSIONS, permissionsOf, ROLES } from "../src/index.js";

/** Copied from blueprint §5. Columns: Super Admin, Manager, Cashier, Kitchen. */
const BLUEPRINT = `
Dashboard             | Full | Full | —    | —
Orders                | Full | Full | Full | —
Kitchen (KDS)         | Full | Full | Full | Full
Products              | Full | Full | —    | View
Categories            | Full | Full | —    | —
Inventory             | Full | Full | Full | Full
Coupons               | Full | Full | —    | —
Delivery & Riders     | Full | Full | Full | Full
Payments & Expenses   | Full | —    | —    | —
Blog                  | Full | Full | —    | —
Brand & Settings      | Full | —    | —    | —
Staff & Roles         | Full | —    | —    | —
My Account / Sign Out | Full | Full | Full | Full`;

const LABELS: Record<Module, string> = {
  dashboard: "Dashboard",
  orders: "Orders",
  kds: "Kitchen (KDS)",
  products: "Products",
  categories: "Categories",
  inventory: "Inventory",
  coupons: "Coupons",
  delivery: "Delivery & Riders",
  payments: "Payments & Expenses",
  blog: "Blog",
  settings: "Brand & Settings",
  staff: "Staff & Roles",
  account: "My Account / Sign Out",
};

test("AC-1.4-4 the matrix equals blueprint §5 cell for cell", () => {
  const shown = { FULL: "Full", VIEW: "View", NONE: "—" };
  const expected = BLUEPRINT.trim().split("\n").map((row) => row.split("|").map((cell) => cell.trim()));
  const actual = MODULES.map((module) => [LABELS[module], ...ROLES.map((role) => shown[ACCESS_MATRIX[module][role]])]);
  expect(actual).toEqual(expected);
});

describe("MASTER_SPEC §7 sub-permissions", () => {
  test.each<[Permission, string]>([
    ["orders.cancel", "super_admin manager"],
    ["orders.refund", "super_admin manager"],
    ["orders.collect_cod", "super_admin manager cashier"],
    ["orders.override_status", "super_admin manager"],
    ["inventory.restock", "super_admin manager"],
    ["inventory.wastage", "super_admin manager cashier kitchen"],
    ["inventory.adjust", "super_admin manager"],
    ["delivery.settings", "super_admin"],
    ["kds.advance", "super_admin manager cashier kitchen"],
    ["kds.undo", "super_admin manager cashier kitchen"],
  ])("%s: %s", (permission, roles) => expect(ROLES.filter((role) => can(role, permission)).join(" ")).toBe(roles));
});

test("no permission reaches past the matrix", () => {
  for (const role of ROLES)
    for (const permission of permissionsOf(role)) {
      const access = ACCESS_MATRIX[permission.split(".")[0] as Module][role];
      expect(access, `${role} ${permission}`).not.toBe("NONE");
      if (access === "VIEW") expect(permission).toMatch(/\.view$/);
    }
});

test("view-only access allows viewing and nothing else", () => {
  expect(can("kitchen", "products.view")).toBe(true);
  expect(can("kitchen", "products.manage")).toBe(false);
});

test("every module has a view permission, and Super Admin holds every permission", () => {
  for (const module of MODULES) expect(PERMISSIONS).toContain(`${module}.view`);
  expect(permissionsOf("super_admin")).toEqual(PERMISSIONS);
});
