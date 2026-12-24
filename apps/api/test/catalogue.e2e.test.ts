import { ADD_ON_GROUP_TYPES, productSchema } from "@sc/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { AddOnGroupType } from "../src/generated/prisma/client.js";
import { createDatabase } from "./support.js";

/** Needs the PostgreSQL server in infra/docker-compose.yml. Works in a database of its own. */

type Database = Awaited<ReturnType<typeof createDatabase>>;
let database: Database;
let db: Database["db"];

const countRows = async () => ({
  branches: await db.branch.count(),
  settings: await db.shopSettings.count(),
  hours: await db.shopHours.count(),
  categories: await db.category.count(),
  products: await db.product.count(),
  groups: await db.addOnGroup.count(),
  options: await db.addOnOption.count(),
  links: await db.productAddOnGroup.count(),
});

beforeAll(async () => {
  database = await createDatabase();
  db = database.db;
}, 60_000);
afterAll(() => database.drop());

describe("the seed", () => {
  test("AC-2.1-1 fills an empty database, and running it twice adds nothing", async () => {
    await seedCatalogue(db);
    const first = await countRows();
    expect(first).toMatchObject({ branches: 1, settings: 1, hours: 7, categories: 5, products: 15, groups: 5, options: 14 });
    await seedCatalogue(db);
    expect(await countRows()).toEqual(first);
  });

  test("AC-2.1-3 every category has 3 featured products, all marked for review", async () => {
    const categories = await db.category.findMany({
      include: { products: { where: { isFeatured: true } } },
      orderBy: { sortOrder: "asc" },
    });
    expect(categories.map((category) => category.slug)).toEqual(["coffee", "iced-coffee", "teas", "mocktails", "energizer"]);
    for (const { slug, products } of categories) expect(products.length, slug).toBeGreaterThanOrEqual(3);
    expect(await db.product.count({ where: { needsReview: false } })).toBe(0);
  });

  test("every product fits the shape the storefront receives", async () => {
    const products = await db.product.findMany({
      include: { addOnGroups: { include: { group: { include: { options: true } } }, orderBy: { sortOrder: "asc" } } },
    });
    for (const product of products) {
      const groups = product.addOnGroups.map(({ group }) => ({
        ...group,
        options: group.options.map((option) => ({ ...option, pricePaisa: Number(option.pricePaisa) })),
      }));
      productSchema.parse({ ...product, basePricePaisa: Number(product.basePricePaisa), soldOut: !product.isAvailable, groups });
    }
    expect(products.some((product) => product.addOnGroups.length === 0), "some products have no add-ons").toBe(true);
    expect(Object.values(AddOnGroupType)).toEqual([...ADD_ON_GROUP_TYPES]);
  });

  test("running it again keeps an approved price and a changed slug", async () => {
    const latte = await db.product.findFirstOrThrow({ where: { slug: "iced-spanish-latte" } });
    await db.product.update({
      where: { id: latte.id },
      data: { slug: "spanish-latte", previousSlugs: { push: latte.slug }, basePricePaisa: 65_000, needsReview: false },
    });
    await seedCatalogue(db);
    expect(await db.product.count()).toBe(15);
    expect(await db.product.findUniqueOrThrow({ where: { id: latte.id } })).toMatchObject({
      slug: "spanish-latte",
      previousSlugs: ["iced-spanish-latte"],
      basePricePaisa: 65_000n,
      needsReview: false,
    });
  });
});

describe("the database refuses", () => {
  let branchId: string;
  let otherBranchId: string;
  let categoryId: string;
  const product = (slug: string, changes = {}) => ({
    data: {
      ...{ branchId, categoryId, slug, name: "Test", description: "", basePricePaisa: 100, imageUrl: "/x.jpg" },
      ...{ temperature: "HOT" as const, caffeine: false, ...changes },
    },
  });

  beforeAll(async () => {
    otherBranchId = (await db.branch.create({ data: { slug: "second", name: "Second" } })).id;
  });
  beforeEach(async () => {
    const category = await db.category.findFirstOrThrow({ where: { slug: "coffee" } });
    ({ id: categoryId, branchId } = category);
  });

  test("AC-2.1-2 a negative price", async () => {
    await expect(db.product.create(product("negative", { basePricePaisa: -1 }))).rejects.toThrow("products_basePricePaisa_check");
    const option = await db.addOnOption.findFirstOrThrow();
    await expect(db.addOnOption.update({ where: { id: option.id }, data: { pricePaisa: -1 } })).rejects.toThrow(
      "add_on_options_pricePaisa_check",
    );
    await expect(db.shopSettings.update({ where: { branchId }, data: { minDeliveryFeePaisa: -1 } })).rejects.toThrow(
      "shop_settings_money_check",
    );
    await expect(db.product.create(product("free", { basePricePaisa: 0 }))).resolves.toBeDefined();
  });

  test("AC-2.1-2 a duplicate slug in the same branch, but not in another", async () => {
    await expect(db.product.create(product("guji-natural"))).rejects.toMatchObject({ code: "P2002" });
    const coffee = { slug: "coffee", name: "Coffee" };
    await expect(db.category.create({ data: { ...coffee, branchId } })).rejects.toMatchObject({ code: "P2002" });
    await expect(db.category.create({ data: { ...coffee, branchId: otherBranchId } })).resolves.toBeDefined();
  });

  test("a product in another branch's category", async () => {
    await expect(db.product.create(product("stray", { branchId: otherBranchId }))).rejects.toMatchObject({ code: "P2003" });
  });

  test("deleting a category that has products", async () => {
    await expect(db.category.delete({ where: { id: categoryId } })).rejects.toMatchObject({ code: "P2003" });
  });

  test("add-on rules that @sc/shared would refuse", async () => {
    const group = { branchId, name: "Bad", type: "SINGLE" as const, min: 0, max: 1, required: false };
    await expect(db.addOnGroup.create({ data: { ...group, max: 2 } })).rejects.toThrow("add_on_groups_type_max_check");
    await expect(db.addOnGroup.create({ data: { ...group, min: 2 } })).rejects.toThrow("add_on_groups_min_max_check");
  });
});

test("opening hours can cross midnight and keep their clock time", async () => {
  const { id: branchId } = await db.branch.findUniqueOrThrow({ where: { slug: "second" } });
  const at = (clock: string) => new Date(`1970-01-01T${clock}:00Z`);
  await db.shopHours.create({ data: { branchId, weekday: 6, opensAt: at("22:00"), closesAt: at("02:00") } });
  const rows = await db.$queryRaw`SELECT "opensAt"::text, "closesAt"::text FROM shop_hours WHERE "branchId" = ${branchId}::uuid`;
  expect(rows).toEqual([{ opensAt: "22:00:00", closesAt: "02:00:00" }]);
});
