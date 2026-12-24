import type { MenuResponse, Product } from "@sc/shared";
import { describe, expect, test } from "vitest";
import { applyFilters, countProducts, NO_FILTERS, readFilters, toQuery } from "./filters";

const id = (n: number) => `01890a5d-ac96-774b-bcce-${String(n).padStart(12, "0")}`;
let next = 0;

function product(name: string, extra: Partial<Product> = {}): Product {
  next += 1;
  return {
    id: id(next),
    slug: name.toLowerCase().replaceAll(" ", "-"),
    name,
    description: "",
    basePricePaisa: 65_000,
    tags: [],
    temperature: "ICED",
    caffeine: true,
    imageUrl: "/images/product-matcha.jpg",
    isFeatured: true,
    soldOut: false,
    groups: [],
    ...extra,
  };
}

const menu: MenuResponse = {
  categories: [
    {
      id: id(901),
      slug: "coffee",
      name: "Coffee",
      products: [
        product("Velvet House Blend", { temperature: "HOT", tags: ["Bestseller"], description: "Milk chocolate and toffee." }),
        product("Soft Serve Affogato", { tags: ["Signature"] }),
      ],
    },
    {
      id: id(902),
      slug: "teas",
      name: "Teas",
      products: [
        product("Ceremonial Matcha Cloud", { tags: ["New"], description: "Uji matcha under vanilla foam." }),
        product("Rooibos Cooler", { caffeine: false }),
      ],
    },
  ],
};

const names = (filters: Parameters<typeof applyFilters>[1]) =>
  applyFilters(menu, filters).flatMap((section) => section.products.map((p) => p.name));

describe("AC-2.5-2 the address bar is the whole state of the page", () => {
  test("reads every filter the page offers", () => {
    const read = readFilters({ cat: "teas", q: " matcha ", temp: "iced", caffeine: "no", tag: "New" }, menu);
    expect(read).toEqual({ cat: "teas", q: "matcha", temp: "ICED", caffeine: "no", tag: "New" });
  });

  test("anything it does not recognise is dropped, never shown as an empty page", () => {
    const read = readFilters({ cat: "nowhere", temp: "warm", caffeine: "maybe", tag: "Unheard-of" }, menu);
    expect(read).toEqual(NO_FILTERS);
  });

  test("a repeated parameter takes its first value", () => {
    expect(readFilters({ temp: ["HOT", "ICED"] }, menu).temp).toBe("HOT");
  });

  test("writes back only what was set, so a plain /menu stays plain", () => {
    expect(toQuery(NO_FILTERS)).toBe("");
    expect(toQuery({ ...NO_FILTERS, q: "iced matcha", temp: "ICED" })).toBe("?q=iced+matcha&temp=ICED");
    expect(readFilters(Object.fromEntries(new URLSearchParams(toQuery({ ...NO_FILTERS, tag: "New" }))), menu).tag).toBe("New");
  });
});

describe("filtering", () => {
  test("no filters keeps the whole menu", () => {
    expect(countProducts(applyFilters(menu, NO_FILTERS))).toBe(4);
  });

  test("hot, iced, caffeine and decaf", () => {
    expect(names({ ...NO_FILTERS, temp: "HOT" })).toEqual(["Velvet House Blend"]);
    expect(names({ ...NO_FILTERS, caffeine: "no" })).toEqual(["Rooibos Cooler"]);
    expect(names({ ...NO_FILTERS, caffeine: "yes" })).toHaveLength(3);
  });

  test("a tag", () => {
    expect(names({ ...NO_FILTERS, tag: "New" })).toEqual(["Ceremonial Matcha Cloud"]);
  });

  test("search looks at the name, the description and the tags, word by word", () => {
    expect(names({ ...NO_FILTERS, q: "matcha" })).toEqual(["Ceremonial Matcha Cloud"]);
    expect(names({ ...NO_FILTERS, q: "toffee" })).toEqual(["Velvet House Blend"]);
    expect(names({ ...NO_FILTERS, q: "bestseller" })).toEqual(["Velvet House Blend"]);
    expect(names({ ...NO_FILTERS, q: "cloud matcha" }), "order does not matter").toEqual(["Ceremonial Matcha Cloud"]);
    expect(names({ ...NO_FILTERS, q: "matcha toffee" }), "every word must appear").toEqual([]);
  });

  test("filters combine, and a category left with nothing drops out", () => {
    const sections = applyFilters(menu, { ...NO_FILTERS, q: "a", temp: "ICED", caffeine: "yes" });
    expect(sections.map((s) => s.slug)).toEqual(["coffee", "teas"]);
    expect(applyFilters(menu, { ...NO_FILTERS, temp: "HOT" }).map((s) => s.slug)).toEqual(["coffee"]);
  });

  test("a search that finds nothing returns no sections at all", () => {
    expect(applyFilters(menu, { ...NO_FILTERS, q: "pizza" })).toEqual([]);
  });

  test("the category in the address bar scrolls the page, it does not filter it", () => {
    expect(countProducts(applyFilters(menu, { ...NO_FILTERS, cat: "teas" }))).toBe(4);
  });

  test("a sold-out drink stays on the menu", () => {
    const withSoldOut: MenuResponse = {
      categories: [{ ...menu.categories[0]!, products: [product("Guji Natural", { soldOut: true })] }],
    };
    expect(applyFilters(withSoldOut, NO_FILTERS)[0]?.products[0]).toMatchObject({ soldOut: true });
  });
});
