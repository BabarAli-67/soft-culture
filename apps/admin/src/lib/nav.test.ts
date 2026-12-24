import { ACCESS_MATRIX, type Module, permissionsOf, ROLES } from "@sc/shared";
import { describe, expect, test } from "vitest";
import { firstPageFor, navFor, NAV_ITEMS, permissionForPath, roleMayOpen } from "./nav";

/** AC-4.2-1: the menu each role sees against the matrix in @sc/shared. */

const MODULE_OF_PATH: Record<string, Module> = {
  "/dashboard": "dashboard",
  "/orders": "orders",
  "/kds": "kds",
  "/delivery": "delivery",
  "/products": "products",
  "/categories": "categories",
  "/inventory": "inventory",
  "/payments": "payments",
  "/coupons": "coupons",
  "/blog": "blog",
  "/settings": "settings",
  "/staff": "staff",
};

describe("the side menu", () => {
  test("lists exactly the modules the matrix opens for each role", () => {
    for (const role of ROLES) {
      const shown = navFor(permissionsOf(role)).flatMap(({ items }) => items.map(({ href }) => href));
      const expected = NAV_ITEMS.filter(({ href }) => {
        const module = MODULE_OF_PATH[href];
        return module !== undefined && ACCESS_MATRIX[module][role] !== "NONE";
      }).map(({ href }) => href);
      expect(shown, role).toEqual(expected);
    }
  });

  test("gives the kitchen only the kitchen screen, stock and the menu to read", () => {
    const kitchen = navFor(permissionsOf("kitchen")).flatMap(({ items }) => items.map(({ href }) => href));
    // In menu order: the shop group first, then the menu and stock group.
    expect(kitchen).toEqual(["/kds", "/delivery", "/products", "/inventory"]);
    expect(kitchen).not.toContain("/payments");
    expect(kitchen).not.toContain("/staff");
    expect(kitchen).not.toContain("/dashboard");
  });

  test("gives money and people to the super admin alone", () => {
    for (const href of ["/payments", "/settings", "/staff"]) {
      expect(navFor(permissionsOf("super_admin")).flatMap(({ items }) => items.map((item) => item.href))).toContain(href);
      for (const role of ["manager", "cashier", "kitchen"] as const) {
        expect(navFor(permissionsOf(role)).flatMap(({ items }) => items.map((item) => item.href)), role).not.toContain(href);
      }
    }
  });

  test("drops a whole group when a role may open none of it", () => {
    const groups = navFor(permissionsOf("cashier")).map(({ label }) => label);
    expect(groups).not.toContain("Money and marketing");
    expect(groups).not.toContain("System and people");
    expect(groups.every((label) => label.length > 0)).toBe(true);
  });

  test("hides everything from someone with no rights at all", () => {
    expect(navFor([])).toEqual([]);
    expect(firstPageFor([])).toBe("/no-access");
  });
});

describe("the right a page needs", () => {
  test("covers the page itself and anything under it", () => {
    expect(permissionForPath("/orders")).toBe("orders.view");
    expect(permissionForPath("/orders/SC-7K2M9X")).toBe("orders.view");
    expect(permissionForPath("/login")).toBeNull();
    expect(permissionForPath("/")).toBeNull();
  });

  test("is not fooled by a path that merely starts with the same letters", () => {
    expect(permissionForPath("/ordersomething")).toBeNull();
    expect(permissionForPath("/staffroom")).toBeNull();
  });

  test("decides what a role may open", () => {
    expect(roleMayOpen("cashier", "/orders")).toBe(true);
    expect(roleMayOpen("cashier", "/payments")).toBe(false);
    expect(roleMayOpen("kitchen", "/kds")).toBe(true);
    expect(roleMayOpen("kitchen", "/orders")).toBe(false);
    // A page with no right of its own, such as sign-in, is open.
    expect(roleMayOpen("kitchen", "/login")).toBe(true);
  });
});

describe("where someone lands after signing in", () => {
  test("is the first page their own role opens", () => {
    expect(firstPageFor(permissionsOf("super_admin"))).toBe("/dashboard");
    expect(firstPageFor(permissionsOf("manager"))).toBe("/dashboard");
    expect(firstPageFor(permissionsOf("cashier"))).toBe("/orders");
    expect(firstPageFor(permissionsOf("kitchen"))).toBe("/kds");
  });
});
