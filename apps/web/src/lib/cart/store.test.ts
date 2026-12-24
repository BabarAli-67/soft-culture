import { beforeEach, describe, expect, test } from "vitest";
import { MAX_LINES, MAX_PER_LINE } from "./line";
import { migrateCart, reviveLines, useCart } from "./store";
import type { CartLine } from "./types";

const drink = (over: Partial<Omit<CartLine, "key" | "qty">> = {}) => ({
  productId: "p1",
  slug: "latte",
  name: "Iced Spanish Latte",
  imageUrl: "/images/product-spanish-latte.jpg",
  optionIds: [] as string[],
  options: [] as CartLine["options"],
  unitPricePaisa: 65_000,
  note: "",
  ...over,
});

beforeEach(() => useCart.getState().clear());

describe("AC-2.7-2 adding", () => {
  test("the same drink with the same options merges into one line", () => {
    expect(useCart.getState().add(drink({ optionIds: ["a", "b"] }), 2)).toBe("ADDED");
    expect(useCart.getState().add(drink({ optionIds: ["b", "a"] }), 3)).toBe("MERGED");
    expect(useCart.getState().lines).toHaveLength(1);
    expect(useCart.getState().lines[0]!.qty).toBe(5);
  });

  test("different options become a line of their own", () => {
    useCart.getState().add(drink({ optionIds: ["a"] }));
    useCart.getState().add(drink({ optionIds: ["a", "b"] }));
    useCart.getState().add(drink({ note: "extra hot" }));
    expect(useCart.getState().lines).toHaveLength(3);
  });

  test("a line stops at twenty and says so", () => {
    useCart.getState().add(drink(), 18);
    expect(useCart.getState().add(drink(), 5)).toBe("LINE_FULL");
    expect(useCart.getState().lines[0]!.qty).toBe(MAX_PER_LINE);
  });

  test("the cart stops at fifty lines", () => {
    for (let i = 0; i < MAX_LINES; i++) useCart.getState().add(drink({ productId: `p${i}` }));
    expect(useCart.getState().add(drink({ productId: "one-too-many" }))).toBe("CART_FULL");
    expect(useCart.getState().lines).toHaveLength(MAX_LINES);
  });
});

describe("editing", () => {
  test("replacing a line puts the new choices in its place", () => {
    useCart.getState().add(drink({ optionIds: ["a"] }), 2);
    const key = useCart.getState().lines[0]!.key;
    useCart.getState().replace(key, drink({ optionIds: ["b"] }), 4);
    expect(useCart.getState().lines).toHaveLength(1);
    expect(useCart.getState().lines[0]!).toMatchObject({ optionIds: ["b"], qty: 4 });
  });

  test("an edit that lands on another line merges with it", () => {
    useCart.getState().add(drink({ optionIds: ["a"] }), 2);
    useCart.getState().add(drink({ optionIds: ["b"] }), 1);
    const [first] = useCart.getState().lines;
    useCart.getState().replace(first!.key, drink({ optionIds: ["b"] }), 3);
    expect(useCart.getState().lines).toHaveLength(1);
    expect(useCart.getState().lines[0]!.qty).toBe(4);
  });

  test("quantity and removal", () => {
    useCart.getState().add(drink());
    const key = useCart.getState().lines[0]!.key;
    useCart.getState().setQty(key, 99);
    expect(useCart.getState().lines[0]!.qty).toBe(MAX_PER_LINE);
    useCart.getState().setQty(key, 0);
    expect(useCart.getState().lines[0]!.qty, "a line never drops below one; removing is its own action").toBe(1);
    useCart.getState().remove(key);
    expect(useCart.getState().lines).toEqual([]);
  });
});

describe("AC-2.7-4 a cart that cannot be trusted", () => {
  test.each([
    ["not an object", 42],
    ["null", null],
    ["no lines", { version: 2 }],
    ["lines that are not an array", { lines: "two lattes" }],
    ["a line missing its product", { lines: [{ slug: "latte", qty: 1 }] }],
    ["a negative price", { lines: [{ ...drink(), unitPricePaisa: -500, qty: 1 }] }],
    ["a quantity that is not a number", { lines: [{ ...drink(), qty: "many" }] }],
  ])("%s becomes an empty cart rather than throwing", (_what, held) => {
    expect(() => reviveLines(held)).not.toThrow();
    expect(reviveLines(held)).toEqual([]);
  });

  test("a sound line is kept, and a broken neighbour is dropped", () => {
    const lines = reviveLines({ lines: [{ ...drink(), qty: 2 }, { slug: "nope" }] });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ slug: "latte", qty: 2 });
    expect(lines[0]!.key).toContain("p1");
  });

  test("a stored quantity beyond the limit is brought back inside it", () => {
    expect(reviveLines({ lines: [{ ...drink(), qty: 500 }] })[0]!.qty).toBe(MAX_PER_LINE);
  });
});

describe("the move from version 1 to version 2", () => {
  test("a version 1 cart held only a count and a total, so it cannot be carried over", () => {
    expect(migrateCart({ count: 3, totalPaisa: 195_000 }, 1)).toMatchObject({ version: 2, lines: [] });
  });

  test("a version 2 cart is carried over line for line", () => {
    const held = { version: 2, lines: [{ ...drink(), qty: 2 }] };
    expect(migrateCart(held, 2).lines).toHaveLength(1);
  });

  test("a cart from a version we do not know yet is read as best we can", () => {
    expect(() => migrateCart({ version: 9, lines: [{ ...drink(), qty: 1 }] }, 9)).not.toThrow();
  });
});

describe("a price that has moved", () => {
  test("acknowledging it makes the new price the line's price", () => {
    useCart.getState().add(drink(), 2);
    const key = useCart.getState().lines[0]!.key;
    useCart.getState().noteChecked({}, { [key]: { fromPaisa: 65_000, toPaisa: 70_000 } });
    useCart.getState().acknowledge();
    expect(useCart.getState().lines[0]!.unitPricePaisa).toBe(70_000);
    expect(useCart.getState().priceChanges).toEqual({});
    expect(useCart.getState().acknowledged).toEqual([key]);
  });

  test("a line whose price did not move is left alone", () => {
    useCart.getState().add(drink(), 1);
    useCart.getState().add(drink({ productId: "p2" }), 1);
    const [first, second] = useCart.getState().lines;
    useCart.getState().noteChecked({}, { [first!.key]: { fromPaisa: 65_000, toPaisa: 80_000 } });
    useCart.getState().acknowledge();
    expect(useCart.getState().lines.find((l) => l.key === second!.key)!.unitPricePaisa).toBe(65_000);
  });
});
