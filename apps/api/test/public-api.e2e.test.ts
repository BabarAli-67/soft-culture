import { menuResponseSchema, productResponseSchema, shopStatusResponseSchema } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { CatalogueEvents } from "../src/modules/catalogue/catalogue.events.js";
import { Clock } from "../src/modules/shop/clock.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/** Needs the PostgreSQL server in infra/docker-compose.yml. Works in a database of its own. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let api: ReturnType<typeof request>;
let now = new Date();

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: { DATABASE_URL: database.url },
    override: (builder) =>
      builder.overrideProvider(REDIS).useValue(offlineRedis).overrideProvider(Clock).useValue({ now: () => now }),
  });
  api = request(started.server);
}, 60_000);
afterAll(async () => {
  await started.app.close();
  await database.drop();
});

beforeEach(async () => {
  await database.db.$executeRaw`TRUNCATE branches CASCADE`;
  await seedCatalogue(database.db);
});

const productId = async (slug: string) => (await database.db.product.findFirstOrThrow({ where: { slug } })).id;
const setProduct = async (slug: string, data: object) => database.db.product.update({ where: { id: await productId(slug) }, data });
const menuSlugs = async () => {
  const menu = menuResponseSchema.parse((await api.get("/v1/menu")).body);
  return menu.categories.flatMap((category) => category.products.map((product) => product.slug));
};

describe("GET /v1/menu", () => {
  test("matches the shared contract, with nothing extra", async () => {
    const response = await api.get("/v1/menu");
    expect(response.status).toBe(200);
    expect(menuResponseSchema.parse(response.body)).toEqual(response.body);
    expect(response.body.categories.map((category: { slug: string }) => category.slug)).toEqual([
      ...["coffee", "iced-coffee", "teas", "mocktails", "energizer"],
    ]);
    const latte = response.body.categories[1].products[0];
    expect(latte).toMatchObject({ slug: "iced-spanish-latte", basePricePaisa: 180_000, soldOut: false });
    expect(latte.groups.map((group: { name: string }) => group.name)).toEqual(["Milk", "Shots", "Syrups", "Sugar level", "Ice level"]);
    expect(latte.groups[0].options.map((option: { name: string }) => option.name)).toEqual(["Regular", "Almond", "Oat"]);
  });

  test("AC-2.2-1 answers 304 to a repeat request, and 200 again once something changes", async () => {
    const first = await api.get("/v1/menu");
    const { etag } = first.headers as { etag: string };
    expect(etag).toMatch(/^"[\w-]+"$/);
    expect(first.headers["cache-control"]).toBe("public, s-maxage=60, stale-while-revalidate=300");

    const repeat = await api.get("/v1/menu").set("If-None-Match", etag);
    expect(repeat.status).toBe(304);
    expect(repeat.text).toBe("");
    expect(repeat.headers).toMatchObject({ etag, "cache-control": first.headers["cache-control"] });

    await setProduct("karak-chai", { basePricePaisa: 50_000 });
    const changed = await api.get("/v1/menu").set("If-None-Match", etag);
    expect(changed.status).toBe(200);
    expect(changed.headers.etag).not.toBe(etag);
  });

  test("AC-2.2-4 leaves out archived products and marks unavailable ones as sold out", async () => {
    await setProduct("karak-chai", { isArchived: true });
    await setProduct("matcha-cloud", { isAvailable: false });
    expect(await menuSlugs()).not.toContain("karak-chai");
    const teas = (await api.get("/v1/menu")).body.categories[2].products;
    expect(teas.map((tea: { slug: string; soldOut: boolean }) => [tea.slug, tea.soldOut])).toEqual([
      ["matcha-cloud", true],
      ["iced-matcha", false],
    ]);
  });

  test("leaves out hidden and archived categories, groups and options", async () => {
    const { db } = database;
    await db.category.updateMany({ where: { slug: "teas" }, data: { isVisible: false } });
    await db.category.updateMany({ where: { slug: "mocktails" }, data: { isArchived: true } });
    await db.addOnGroup.updateMany({ where: { name: "Syrups" }, data: { isArchived: true } });
    await db.addOnOption.updateMany({ where: { name: { in: ["Oat", "Single", "Double"] } }, data: { isArchived: true } });

    const { categories } = (await api.get("/v1/menu")).body;
    expect(categories.map((category: { slug: string }) => category.slug)).toEqual(["coffee", "iced-coffee", "energizer"]);
    const { groups } = categories[1].products[0];
    expect(groups.map((group: { name: string }) => group.name), "Shots has no options left").toEqual(["Milk", "Sugar level", "Ice level"]);
    expect(groups[0].options.map((option: { name: string }) => option.name)).toEqual(["Regular", "Almond"]);
  });

  test("uses the main branch by default and never mixes branches", async () => {
    await database.db.branch.create({ data: { slug: "second", name: "Second", categories: { create: { slug: "coffee", name: "Coffee" } } } });
    expect((await api.get("/v1/menu")).body).toEqual((await api.get("/v1/menu?branch=main")).body);
    expect((await api.get("/v1/menu?branch=second")).body.categories).toMatchObject([{ slug: "coffee", products: [] }]);
  });

  test("an unknown branch is a 404 and a malformed one a 422, neither cached", async () => {
    const unknown = await api.get("/v1/menu?branch=nowhere");
    expect(unknown.body).toMatchObject({ type: "urn:soft-culture:problem:not-found", status: 404 });
    const malformed = await api.get("/v1/menu?branch=No%20Where");
    expect(malformed.body).toMatchObject({ status: 422, errors: [{ path: "branch" }] });
    for (const { headers } of [unknown, malformed]) expect(headers["cache-control"]).toBeUndefined();
  });

  test("AC-2.2-5 answers within 50 ms, 95 times out of 100, once warm", async () => {
    const times: number[] = [];
    for (let i = 0; i < 120; i++) {
      const start = performance.now();
      await api.get("/v1/menu").expect(200);
      times.push(performance.now() - start);
    }
    const warm = times.slice(20).sort((a, b) => a - b);
    expect(warm[94]).toBeLessThan(50);
  });
});

describe("GET /v1/products/:slug", () => {
  test("matches the shared contract, has its category, and answers 304", async () => {
    const response = await api.get("/v1/products/matcha-cloud");
    expect(response.status).toBe(200);
    expect(productResponseSchema.parse(response.body)).toEqual(response.body);
    expect(response.body.category).toMatchObject({ slug: "teas", name: "Teas" });
    const repeat = await api.get("/v1/products/matcha-cloud").set("If-None-Match", response.headers.etag as string);
    expect(repeat.status).toBe(304);
  });

  test("a product can have no add-ons", async () => {
    expect((await api.get("/v1/products/guji-natural")).body.groups).toEqual([]);
  });

  test("an old slug is a 301 to the current one", async () => {
    await setProduct("iced-spanish-latte", { slug: "spanish-latte", previousSlugs: ["latte", "iced-spanish-latte"] });
    const moved = await api.get("/v1/products/iced-spanish-latte").redirects(0);
    expect(moved.status).toBe(301);
    expect(moved.body).toEqual({ slug: "spanish-latte" });
    expect(moved.headers.location).toBe("/v1/products/spanish-latte?branch=main");
    expect(moved.headers["cache-control"], "browsers keep a 301 for good without this").toContain("s-maxage=60");
    expect((await api.get("/v1/products/latte").redirects(1)).body.slug).toBe("spanish-latte");
  });

  test("a slug in use wins over another product's old one", async () => {
    await setProduct("karak-chai", { previousSlugs: ["iced-matcha"] });
    expect((await api.get("/v1/products/iced-matcha")).body.slug).toBe("iced-matcha");
  });

  test("a branch only answers for its own products, by current or old slug", async () => {
    await database.db.branch.create({ data: { slug: "second", name: "Second" } });
    await setProduct("karak-chai", { previousSlugs: ["chai"] });
    for (const slug of ["karak-chai", "chai"]) {
      expect((await api.get(`/v1/products/${slug}?branch=second`).redirects(0)).status, slug).toBe(404);
    }
  });

  test("unknown, malformed, archived and hidden products are 404 problems", async () => {
    await setProduct("karak-chai", { isArchived: true, previousSlugs: ["chai"] });
    await database.db.category.updateMany({ where: { slug: "energizer" }, data: { isVisible: false } });
    for (const slug of ["nope", "%00", "Karak%20Chai", "karak-chai", "chai", "yuzu-cold-energizer"]) {
      const response = await api.get(`/v1/products/${slug}`);
      expect(response.status, slug).toBe(404);
      expect(response.headers["content-type"], slug).toMatch(/^application\/problem\+json/);
      expect(response.headers["cache-control"], slug).toBeUndefined();
    }
  });
});

describe("GET /v1/shop/status", () => {
  const at = (time: string) => {
    now = new Date(`2026-12-22T${time}+05:00`); // a Tuesday
    return api.get("/v1/shop/status");
  };
  const branchId = async () => (await database.db.branch.findUniqueOrThrow({ where: { slug: "main" } })).id;

  test("matches the shared contract and follows the stored hours in Karachi", async () => {
    const open = await at("12:00:00");
    expect(shopStatusResponseSchema.parse(open.body)).toEqual(open.body);
    expect(open.body).toEqual({
      ...{ isOpen: true, reason: "HOURS", busyEtaMinutes: 15 },
      ...{ opensAt: "2026-12-22T02:00:00.000Z", closesAt: "2026-12-22T14:00:00.000Z" },
    });
    expect(open.headers["cache-control"]).toBe("no-store");
    expect((await at("18:59:59")).body.isOpen).toBe(true);
    expect((await at("19:00:00")).body).toEqual({
      ...{ isOpen: false, reason: "HOURS", busyEtaMinutes: 15, nextOpenAt: "2026-12-23T02:00:00.000Z" },
    });
  });

  test("AC-2.2-2 stored hours can cross midnight", async () => {
    const clock = (time: string) => new Date(`1970-01-01T${time}:00Z`);
    await database.db.shopHours.updateMany({ data: { opensAt: clock("22:00"), closesAt: clock("02:00") } });
    expect((await at("01:30:00")).body.isOpen).toBe(true);
    expect((await at("02:00:00")).body.isOpen).toBe(false);
  });

  test("AC-2.2-3 the switch set to Off closes the shop whatever the hours say", async () => {
    await database.db.shopOverride.create({ data: { branchId: await branchId(), isOpen: false } });
    expect((await at("12:00:00")).body).toEqual({ isOpen: false, reason: "OVERRIDE", busyEtaMinutes: 15 });
  });

  test("an unknown branch is a 404", async () => {
    expect((await api.get("/v1/shop/status?branch=nowhere")).status).toBe(404);
  });
});

test("other modules can announce and hear catalogue changes", () => {
  const events = started.app.get(CatalogueEvents);
  const heard: unknown[] = [];
  events.on("catalogue.changed", (event) => heard.push(event));
  events.emit("catalogue.changed", { branchId: "b1" });
  expect(heard).toEqual([{ branchId: "b1" }]);
});
