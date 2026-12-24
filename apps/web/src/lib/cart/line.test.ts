import { describe, expect, test } from "vitest";
import { clampQty, countOf, lineKey, MAX_LINES, MAX_PER_LINE, subtotalOf, tidyNote } from "./line";
import type { CartLine } from "./types";

const line = (over: Partial<CartLine> = {}): CartLine => ({
  key: "k",
  productId: "p1",
  slug: "latte",
  name: "Latte",
  imageUrl: "/images/product-matcha.jpg",
  optionIds: [],
  options: [],
  unitPricePaisa: 65_000,
  qty: 1,
  note: "",
  ...over,
});

describe("AC-2.7-2 what counts as the same order", () => {
  test("the same drink, options and note is one line however the ids are ordered", () => {
    expect(lineKey("p1", ["b", "a"], "hot")).toBe(lineKey("p1", ["a", "b"], "hot"));
  });

  test("different options, notes or products are different lines", () => {
    const base = lineKey("p1", ["a"], "");
    expect(lineKey("p1", ["a", "b"], "")).not.toBe(base);
    expect(lineKey("p1", ["a"], "extra hot")).not.toBe(base);
    expect(lineKey("p2", ["a"], "")).not.toBe(base);
  });

  test("notes that differ only in spacing are the same note", () => {
    expect(lineKey("p1", [], "  extra   hot ")).toBe(lineKey("p1", [], "extra hot"));
    expect(tidyNote("  extra   hot ")).toBe("extra hot");
    expect(tidyNote("x".repeat(200))).toHaveLength(140);
  });
});

describe("limits", () => {
  test("a line holds between one and twenty", () => {
    expect(clampQty(0)).toBe(1);
    expect(clampQty(-4)).toBe(1);
    expect(clampQty(7.8)).toBe(7);
    expect(clampQty(999)).toBe(MAX_PER_LINE);
    expect(MAX_PER_LINE).toBe(20);
    expect(MAX_LINES).toBe(50);
  });
});

describe("the subtotal", () => {
  test("is the lines multiplied out", () => {
    expect(subtotalOf([line({ qty: 2 }), line({ key: "k2", unitPricePaisa: 10_000, qty: 3 })])).toBe(160_000);
    expect(countOf([line({ qty: 2 }), line({ key: "k2", qty: 3 })])).toBe(5);
  });

  test("AC-2.7-3 leaves out anything the menu no longer offers", () => {
    const lines = [line({ key: "ok", qty: 2 }), line({ key: "gone", unitPricePaisa: 50_000 })];
    expect(subtotalOf(lines, { gone: { kind: "GONE" } })).toBe(130_000);
  });
});
