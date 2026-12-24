import type { MenuResponse, Product } from "@sc/shared";
import { describe, expect, test } from "vitest";
import { type FeaturedCategory, featuredByCategory, latest, needsChoosing } from "./featured";

const id = (n: number) => `01890a5d-ac96-774b-bcce-${String(n).padStart(12, "0")}`;

function product(slug: string, extra: Partial<Product> = {}): Product {
  return {
    id: id(Math.abs([...slug].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7)) % 1e12),
    slug,
    name: slug,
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

const menu = (categories: { slug: string; products: Product[] }[]): MenuResponse => ({
  categories: categories.map(({ slug, products }, index) => ({ id: id(900 + index), slug, name: slug, products })),
});

const slugsOf = (categories: ReturnType<typeof featuredByCategory>) =>
  Object.fromEntries(categories.map((category) => [category.slug, category.products.map((p) => p.slug)]));

describe("AC-2.4-1 a tab holds exactly the products the API marked featured", () => {
  test("keeps the featured ones, in the order they arrived", () => {
    const found = featuredByCategory(
      menu([
        { slug: "coffee", products: [product("house-blend"), product("affogato", { isFeatured: false }), product("guji")] },
        { slug: "teas", products: [product("matcha")] },
      ]),
    );
    expect(slugsOf(found)).toEqual({ coffee: ["house-blend", "guji"], teas: ["matcha"] });
  });

  test("a category with nothing featured is left out, so no tab is empty", () => {
    const found = featuredByCategory(
      menu([
        { slug: "coffee", products: [product("house-blend")] },
        { slug: "mocktails", products: [product("spritz", { isFeatured: false })] },
        { slug: "energizer", products: [] },
      ]),
    );
    expect(found.map((category) => category.slug)).toEqual(["coffee"]);
  });

  test("shows at most four, and whatever exists below three", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((slug) => product(slug));
    const found = featuredByCategory(menu([{ slug: "coffee", products: six }, { slug: "teas", products: [product("matcha")] }]));
    expect(slugsOf(found)).toEqual({ coffee: ["a", "b", "c", "d"], teas: ["matcha"] });
  });

  test("a sold-out product is still on the menu, flagged", () => {
    const found = featuredByCategory(menu([{ slug: "teas", products: [product("matcha", { soldOut: true })] }]));
    expect(found[0]?.products[0]).toMatchObject({ slug: "matcha", soldOut: true });
  });
});

describe("when the API cannot be read", () => {
  const remembered: FeaturedCategory[] = [{ id: id(900), slug: "coffee", name: "Coffee", products: [product("house-blend")] }];

  test("a fresh answer wins, and is never called stale", () => {
    const fresh: FeaturedCategory[] = [{ id: id(901), slug: "teas", name: "Teas", products: [product("matcha")] }];
    expect(latest(fresh, remembered)).toEqual({ categories: fresh, stale: false });
    expect(latest([], remembered), "an empty menu is an answer, not a failure").toEqual({ categories: [], stale: false });
  });

  test("the last menu this server saw is shown, and marked stale", () => {
    expect(latest(null, remembered)).toEqual({ categories: remembered, stale: true });
  });

  test("with nothing to fall back on, the section shows its apology instead", () => {
    expect(latest(null, null)).toEqual({ categories: [], stale: false });
  });
});

describe("quick-add", () => {
  const group = (required: boolean) => ({
    id: id(1),
    name: "Milk",
    type: "SINGLE" as const,
    min: required ? 1 : 0,
    max: 1,
    required,
    options: [{ id: id(2), name: "Regular", pricePaisa: 0, isAvailable: true }],
  });

  test("a drink with a required choice has to be opened, one without goes straight in", () => {
    expect(needsChoosing(product("plain"))).toBe(false);
    expect(needsChoosing(product("optional", { groups: [group(false)] }))).toBe(false);
    expect(needsChoosing(product("sized", { groups: [group(false), group(true)] }))).toBe(true);
  });
});
