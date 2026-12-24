import { type CartQuoteRequest, cartQuoteResponseSchema } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { MapsProvider, MapsUnavailableError } from "../src/modules/delivery/maps.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/** POST /v1/cart/quote. Needs the PostgreSQL server in infra/docker-compose.yml. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let km: number | Error;

beforeAll(async () => {
  database = await createDatabase();
  const maps = { distanceKm: () => (km instanceof Error ? Promise.reject(km) : Promise.resolve(km)) };
  started = await startApp({
    env: { DATABASE_URL: database.url },
    override: (builder) => builder.overrideProvider(REDIS).useValue(offlineRedis).overrideProvider(MapsProvider).useValue(maps),
  });
}, 60_000);
afterAll(async () => {
  await started.app.close();
  await database.drop();
});
beforeEach(async () => {
  km = 3.2;
  await database.db.$executeRaw`TRUNCATE branches CASCADE`;
  await seedCatalogue(database.db);
  await database.db.branch.updateMany({ data: { lat: 31.52, lng: 74.35 } });
});

const DELIVERY = { type: "DELIVERY", lat: 31.55, lng: 74.33 } as const;
const PICKUP = { type: "PICKUP" } as const;

const product = (slug: string) => database.db.product.findFirstOrThrow({ where: { slug } });
const option = (name: string) => database.db.addOnOption.findFirstOrThrow({ where: { name } });
const line = async (slug: string, change: object = {}) => ({ productId: (await product(slug)).id, optionIds: [], qty: 1, ...change });
const quote = (lines: object[], fulfilment: CartQuoteRequest["fulfilment"] = PICKUP) =>
  request(started.server).post("/v1/cart/quote").send({ lines, fulfilment });
const setSettings = (data: object) => database.db.shopSettings.updateMany({ data });

describe("delivery in the total", () => {
  test("the fee is added, and taxed with the rest", async () => {
    await setSettings({ taxBps: 1_000 });
    const { basePricePaisa } = await product("guji-natural");
    const subtotalPaisa = Number(basePricePaisa) * 2;
    const response = await quote([await line("guji-natural", { qty: 2 })], DELIVERY);
    expect(response.status).toBe(200);
    expect(cartQuoteResponseSchema.parse(response.body)).toEqual(response.body);
    const taxPaisa = (subtotalPaisa + 20_000) / 10;
    expect(response.body).toMatchObject({
      ...{ subtotalPaisa, discountPaisa: 0, deliveryFeePaisa: 20_000, taxPaisa },
      totalPaisa: subtotalPaisa + 20_000 + taxPaisa,
    });
  });

  test("pickup pays none, even when the map service is down", async () => {
    km = new MapsUnavailableError("down");
    const response = await quote([await line("guji-natural")]);
    expect(response.status).toBe(200);
    expect(response.body.deliveryFeePaisa).toBe(0);
  });

  test("free from the amount in the settings, and not one paisa below it", async () => {
    const { basePricePaisa } = await product("guji-natural");
    const lines = [await line("guji-natural")];
    await setSettings({ freeDeliveryOverPaisa: basePricePaisa });
    expect((await quote(lines, DELIVERY)).body.deliveryFeePaisa).toBe(0);
    await setSettings({ freeDeliveryOverPaisa: basePricePaisa + 1n });
    expect((await quote(lines, DELIVERY)).body.deliveryFeePaisa).toBe(20_000);
  });

  test("an address we cannot reach has no total", async () => {
    const lines = [await line("guji-natural")];
    km = 10.01;
    const tooFar = await quote(lines, DELIVERY);
    expect(tooFar.status).toBe(422);
    expect(tooFar.body.code).toBe("OUT_OF_RANGE");
    expect((await quote(lines, { ...DELIVERY, lat: 51.5 })).body.code).toBe("OUTSIDE_PAKISTAN");
    km = new MapsUnavailableError("down");
    expect((await quote(lines, DELIVERY)).body).toMatchObject({ status: 503, detail: "Delivery quote unavailable - choose pickup" });
  });
});

describe("AC-3.1-1 the server decides the prices", () => {
  test("a price the caller invented is reported, not charged", async () => {
    const real = Number((await product("guji-natural")).basePricePaisa);
    const response = await quote([await line("guji-natural", { seenUnitPricePaisa: 1, unitPricePaisa: 1 })]);
    expect(response.body).toMatchObject({ totalPaisa: real, changes: [{ line: 0, fromPaisa: 1, toPaisa: real }] });
  });

  test("drinks the shop cannot make: 409, listed", async () => {
    await database.db.product.updateMany({ where: { slug: "guji-natural" }, data: { isAvailable: false } });
    await database.db.product.updateMany({ where: { slug: "velvet-house-blend" }, data: { isArchived: true } });
    const response = await quote([await line("guji-natural"), await line("velvet-house-blend")]);
    expect(response.status).toBe(409);
    expect(response.body.unavailable).toMatchObject([
      { line: 0, reason: "SOLD_OUT" },
      { line: 1, reason: "ARCHIVED" },
    ]);
  });

  test("another drink's add-on: 422", async () => {
    const response = await quote([await line("guji-natural", { optionIds: [(await option("Oat")).id] })]);
    expect(response.status).toBe(422);
    expect(response.body.problems).toMatchObject([{ line: 0, code: "OPTION_NOT_ON_PRODUCT" }]);
  });

  test.each([0, -1, 21, 1.5])("a quantity of %f: 422", async (qty) =>
    expect((await quote([await line("guji-natural", { qty })])).status).toBe(422),
  );
});

test("a branch has both halves of its position or neither", async () => {
  await expect(database.db.branch.updateMany({ data: { lng: null } })).rejects.toThrow("branches_position_check");
  await expect(database.db.branch.updateMany({ data: { lat: 91 } })).rejects.toThrow("branches_position_range_check");
});
