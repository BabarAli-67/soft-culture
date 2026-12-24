import { describe, expect, test } from "vitest";
import type { MenuResponse } from "@sc/shared";
import { revalidate } from "./revalidate";
import type { CartLine } from "./types";

const option = (id: string, pricePaisa = 20_000, isAvailable = true) => ({ id, name: `Option ${id}`, pricePaisa, isAvailable });

const product = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  slug: "latte",
  name: "Latte",
  description: "",
  imageUrl: "/images/product-matcha.jpg",
  basePricePaisa: 65_000,
  soldOut: false,
  temperature: "HOT",
  caffeine: "CAFFEINATED",
  tags: [],
  category: { id: "c1", slug: "coffee", name: "Coffee" },
  groups: [{ id: "g1", name: "Milk", type: "SINGLE", required: true, min: 1, max: 1, options: [option("o1"), option("o2")] }],
  ...over,
});

const menuOf = (...products: unknown[]): MenuResponse =>
  ({ branch: { id: "b1", slug: "main", name: "Main" }, categories: [{ id: "c1", slug: "coffee", name: "Coffee", products }] }) as unknown as MenuResponse;

const line = (over: Partial<CartLine> = {}): CartLine => ({
  key: "k",
  productId: "p1",
  slug: "latte",
  name: "Latte",
  imageUrl: "/images/product-matcha.jpg",
  optionIds: ["o1"],
  options: [{ id: "o1", name: "Option o1", pricePaisa: 20_000 }],
  unitPricePaisa: 85_000,
  qty: 1,
  note: "",
  ...over,
});

describe("AC-2.7-3 checking the cart against the menu", () => {
  test("a drink that is still there with the same price raises nothing", () => {
    expect(revalidate([line()], menuOf(product()))).toEqual({ warnings: {}, priceChanges: {} });
  });

  test("a drink that has left the menu is flagged", () => {
    expect(revalidate([line()], menuOf()).warnings.k).toMatchObject({ kind: "GONE" });
  });

  test("a drink marked sold out is flagged", () => {
    expect(revalidate([line()], menuOf(product({ soldOut: true }))).warnings.k).toMatchObject({ kind: "SOLD_OUT" });
  });

  test("an add-on that is no longer available is flagged by name", () => {
    const gone = product({ groups: [{ id: "g1", name: "Milk", type: "SINGLE", required: true, min: 1, max: 1, options: [option("o1", 20_000, false)] }] });
    expect(revalidate([line()], menuOf(gone)).warnings.k).toMatchObject({ kind: "OPTION_GONE", detail: "Option o1 is unavailable" });
  });

  test("a price that has moved is reported as it was and as it is", () => {
    const dearer = product({ basePricePaisa: 70_000 });
    expect(revalidate([line()], menuOf(dearer)).priceChanges.k).toEqual({ fromPaisa: 85_000, toPaisa: 90_000 });
    expect(revalidate([line()], menuOf(dearer)).warnings).toEqual({});
  });

  test("a flagged line is not also reported as a price change", () => {
    const both = product({ soldOut: true, basePricePaisa: 99_000 });
    const result = revalidate([line()], menuOf(both));
    expect(result.warnings.k).toBeDefined();
    expect(result.priceChanges).toEqual({});
  });
});
