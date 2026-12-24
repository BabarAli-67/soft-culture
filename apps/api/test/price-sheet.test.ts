import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { ADD_ON_GROUPS, CATEGORIES } from "../src/database/seed-data.js";

/** Only the first six columns are ours. The client fills in the rest. */
const sheet = readFileSync(new URL("../../../docs/data/price-sheet.csv", import.meta.url), "utf8")
  .trimEnd()
  .split(/\r?\n/)
  .slice(1);
const cell = (value: string) => (value.includes(",") ? `"${value}"` : value);
const row = (type: string, group: string, item: string, slug: string) => [type, group, item, slug].map(cell).join(",");
const priceIn = (start: string) =>
  sheet.filter((line) => line.startsWith(`${start},`)).map((line) => line.slice(start.length + 1).split(",")[1]);

test("AC-2.1-3 the price sheet lists every seeded price, and nothing else", () => {
  const products = CATEGORIES.flatMap((category) =>
    category.products.map((product) => [row("Product", category.name, product.name, product.slug), product.pricePaisa] as const),
  );
  const options = ADD_ON_GROUPS.flatMap((group) =>
    group.options.map((option) => [row("Add-on", group.name, option.name, ""), option.pricePaisa] as const),
  );

  for (const [start, paisa] of [...products, ...options]) expect(priceIn(start), start).toEqual([String(paisa / 100)]);
  expect(sheet).toHaveLength(products.length + options.length);
});
