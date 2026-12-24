import { randomUUID } from "node:crypto";
import { orderCreateResponseSchema, orderReceiptResponseSchema } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { MapsProvider } from "../src/modules/delivery/maps.js";
import { PAYMENT_PROVIDERS, type PaymentAttempt } from "../src/modules/payments/payment-provider.js";
import { Clock } from "../src/modules/shop/clock.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/** Placing an order. Needs the PostgreSQL server in infra/docker-compose.yml. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date;
let km: number;

/** Wednesday noon in Karachi. The seeded hours are 7:00 to 19:00. */
const NOON = new Date("2026-12-23T07:00:00Z");
const HOUR = 3_600_000;

/** A made-up company that takes cards on its own site. The real one has payments.e2e.test.ts. */
const cards = {
  ...{ method: "CARD", ready: true, newReference: () => randomUUID() },
  start: ({ orderCode }: PaymentAttempt) => ({ step: { next: "REDIRECT", url: `https://pay.example.com/${orderCode}` } }),
};

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: { DATABASE_URL: database.url },
    override: (builder) =>
      builder
        .overrideProvider(REDIS)
        .useValue(offlineRedis)
        .overrideProvider(MapsProvider)
        .useValue({ distanceKm: () => Promise.resolve(km) })
        .overrideProvider(PAYMENT_PROVIDERS)
        .useValue([cards])
        .overrideProvider(Clock)
        .useValue({ now: () => now }),
  });
}, 60_000);
afterAll(async () => {
  await started.app.close();
  await database.drop();
});
beforeEach(async () => {
  now = NOON;
  km = 3.2;
  await database.db.$executeRaw`TRUNCATE branches, idempotency_keys CASCADE`;
  await seedCatalogue(database.db);
  await database.db.branch.updateMany({ data: { lat: 31.52, lng: 74.35 } });
  // Above every order here. The limit itself is tested in payments.e2e.test.ts.
  await database.db.shopSettings.updateMany({ data: { codCapPaisa: 10_000_000n } });
});

const GUJI = "guji-natural";
const product = (slug: string) => database.db.product.findFirstOrThrow({ where: { slug } });
const DELIVERY = { type: "DELIVERY", address: "12 Main Boulevard, Gulberg", lat: 31.55, lng: 74.33 };

/** Two Guji for pickup, paid in cash, at the right total unless told otherwise. */
async function order(change: object = {}) {
  const { id, basePricePaisa } = await product(GUJI);
  return {
    contact: { name: "Ayesha", phone: "0300-1234567" },
    fulfilment: { type: "PICKUP" } as object,
    lines: [{ productId: id, optionIds: [] as string[], qty: 2 }],
    paymentMethod: "COD",
    reviewedTotalPaisa: Number(basePricePaisa) * 2,
    ...change,
  };
}
const place = (body: object, key: string = randomUUID()) =>
  request(started.server).post("/v1/orders").set("Idempotency-Key", key).send(body);
const count = () => database.db.order.count();

describe("a cash order", () => {
  test("is placed, with its lines, customer and history", async () => {
    const response = await place(await order());
    expect(response.status).toBe(201);
    expect(orderCreateResponseSchema.parse(response.body)).toEqual(response.body);
    expect(response.body).toMatchObject({ status: "PLACED", paymentStatus: "COD_PENDING", payment: { next: "NONE" } });

    const saved = await database.db.order.findUniqueOrThrow({
      where: { code: response.body.code },
      include: { customer: true, items: true, history: true },
    });
    expect(saved).toMatchObject({ type: "PICKUP", placedAt: NOON, address: null, distanceKm: null, version: 1 });
    expect(saved.customer).toMatchObject({ name: "Ayesha", phoneE164: "+923001234567" });
    expect(saved.items).toMatchObject([{ nameSnapshot: "Guji Natural, Ethiopia", qty: 2 }]);
    expect(saved.history).toMatchObject([{ from: null, to: "PLACED" }]);
  });

  test("for delivery keeps the address, the distance and the fee", async () => {
    const body = await order({ fulfilment: DELIVERY });
    const response = await place({ ...body, reviewedTotalPaisa: body.reviewedTotalPaisa + 20_000 });
    expect(response.status).toBe(201);
    const saved = await database.db.order.findFirstOrThrow();
    expect(saved).toMatchObject({ address: { text: DELIVERY.address }, deliveryFeePaisa: 20_000n });
    expect([saved.distanceKm, saved.lat, saved.lng].map(Number)).toEqual([3.2, 31.55, 74.33]);
  });

  test("keeps each add-on's name, price and group as they were", async () => {
    const { id } = await product("matcha-cloud");
    const { groups } = (await request(started.server).get("/v1/products/matcha-cloud")).body;
    const chosen = groups
      .filter((group: { required: boolean; min: number }) => group.required || group.min > 0)
      .concat(groups.find((group: { name: string }) => group.name === "Milk"))
      .filter((group: unknown, index: number, all: unknown[]) => group && all.indexOf(group) === index)
      .map((group: { id: string; options: { id: string; name: string; pricePaisa: number }[] }) => ({ ...group.options.at(-1), groupId: group.id }));
    const lines = [{ productId: id, optionIds: chosen.map((option: { id: string }) => option.id), qty: 1 }];
    const quote = await request(started.server).post("/v1/cart/quote").send({ lines, fulfilment: { type: "PICKUP" } });
    const response = await place(await order({ lines, reviewedTotalPaisa: quote.body.totalPaisa }));
    expect(response.status).toBe(201);
    const item = await database.db.orderItem.findFirstOrThrow({ include: { addOns: true } });
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect((item.optionsSnapshot as { id: string }[]).sort(byId)).toMatchObject(
      chosen.map(({ id, name, pricePaisa, groupId }: Record<string, unknown>) => ({ id, name, pricePaisa, groupId })).sort(byId),
    );
    expect(item.addOns).toHaveLength(chosen.length);
  });

  test("the same phone, written another way, is the same customer", async () => {
    await place(await order());
    await place(await order({ contact: { name: "Ayesha K", phone: "+92 300 1234567" } }));
    expect(await database.db.customer.findMany()).toMatchObject([{ name: "Ayesha K" }]);
    expect(await count()).toBe(2);
  });
});

test("an online order waits for payment and says where to pay", async () => {
  await database.db.shopSettings.updateMany({ data: { paymentMethods: ["COD", "CARD"] } });
  const { status, body } = await place(await order({ paymentMethod: "CARD" }));
  expect(status).toBe(201);
  expect(body).toMatchObject({
    ...{ status: "PENDING_PAYMENT", paymentStatus: "UNPAID" },
    payment: { next: "REDIRECT", url: `https://pay.example.com/${body.code}` },
  });
  expect(await database.db.order.findFirstOrThrow()).toMatchObject({ placedAt: null });
});

describe("AC-3.3-1 one ticket, one order", () => {
  test("a repeat gets the same answer", async () => {
    const [body, key] = [await order(), randomUUID()];
    const first = await place(body, key);
    const second = await place(body, key);
    expect([second.status, second.body]).toEqual([201, first.body]);
    expect(await count()).toBe(1);
  });

  test("so do five at the same moment", async () => {
    const [body, key] = [await order(), randomUUID()];
    const answers = await Promise.all(Array.from({ length: 5 }, () => place(body, key)));
    expect(answers.map(({ status }) => status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(answers.map(({ body: { code } }) => code)).size).toBe(1);
    expect(await count()).toBe(1);
  });

  test("a retry finds its order after the shop has closed and the price has moved", async () => {
    const [body, key] = [await order(), randomUUID()];
    const first = await place(body, key);
    now = new Date(NOON.getTime() + 12 * HOUR);
    await database.db.product.updateMany({ data: { basePricePaisa: 1n } });
    expect((await place(body, key)).body).toEqual(first.body);
  });

  test("the ticket cannot be used for a different order", async () => {
    const key = randomUUID();
    await place(await order(), key);
    const response = await place(await order({ contact: { name: "Bilal", phone: "03017654321" } }), key);
    expect(response.status).toBe(422);
    expect(response.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  test("a refused order does not use the ticket up", async () => {
    const [body, key] = [await order(), randomUUID()];
    expect((await place({ ...body, reviewedTotalPaisa: 1 }, key)).status).toBe(409);
    expect((await place(body, key)).status).toBe(201);
  });

  test("it is kept for 24 hours, then forgotten", async () => {
    const [body, key] = [await order(), randomUUID()];
    await place(body, key);
    now = new Date(NOON.getTime() + 24 * HOUR - 1);
    await place(body, key);
    expect(await count()).toBe(1);
    now = new Date(NOON.getTime() + 24 * HOUR);
    expect((await place(body, key)).status).toBe(201);
    expect(await count()).toBe(2);
    expect(await database.db.idempotencyKey.count()).toBe(1);
  });

  test.each([undefined, "", "1", "not-a-uuid"])("without a proper one there is no order: %j", async (key) => {
    const send = request(started.server).post("/v1/orders");
    const response = await (key === undefined ? send : send.set("Idempotency-Key", key)).send(await order());
    expect(response.status).toBe(422);
    expect(response.body.errors[0].path).toBe("Idempotency-Key");
    expect(await count()).toBe(0);
  });
});

describe("orders that are refused", () => {
  const refused = async (body: object, status: number, expected: object) => {
    const response = await place(body);
    expect(response.status).toBe(status);
    expect(response.body).toMatchObject(expected);
    expect([await count(), await database.db.customer.count(), await database.db.idempotencyKey.count()]).toEqual([0, 0, 0]);
  };

  test("AC-3.3-2 the shop is switched off", async () => {
    const { id: branchId } = await database.db.branch.findFirstOrThrow();
    await database.db.shopOverride.create({ data: { branchId, isOpen: false } });
    await refused(await order(), 409, { code: "SHOP_CLOSED" });
  });

  test("AC-3.3-2 or it is after hours", async () => {
    now = new Date("2026-12-23T14:00:00Z");
    await refused(await order(), 409, { code: "SHOP_CLOSED", nextOpenAt: "2026-12-24T02:00:00.000Z" });
  });

  test("AC-3.3-3 the address is too far, and the limit is stated", async () => {
    km = 10.01;
    await refused(await order({ fulfilment: DELIVERY }), 422, { code: "OUT_OF_RANGE", detail: expect.stringContaining("10 km") as string });
  });

  test("AC-3.3-4 the price moved after the review: here is the new one", async () => {
    const body = await order();
    await database.db.product.updateMany({ where: { slug: GUJI }, data: { basePricePaisa: 123_000n } });
    await refused(body, 409, { code: "TOTAL_CHANGED", quote: { totalPaisa: 246_000 } });
  });

  test("a drink sold out", async () => {
    await database.db.product.updateMany({ where: { slug: GUJI }, data: { isAvailable: false } });
    await refused(await order(), 409, { unavailable: [{ line: 0, reason: "SOLD_OUT" }] });
  });

  test("the way to pay is switched off, or nobody can take it yet", async () => {
    await refused(await order({ paymentMethod: "CARD" }), 422, { code: "PAYMENT_METHOD_UNAVAILABLE" });
    await database.db.shopSettings.updateMany({ data: { paymentMethods: ["JAZZCASH"] } });
    await refused(await order({ paymentMethod: "JAZZCASH" }), 422, { code: "PAYMENT_METHOD_UNAVAILABLE" });
    await refused(await order(), 422, { code: "PAYMENT_METHOD_UNAVAILABLE" });
  });

  test.each([
    ["contact.phone", { contact: { name: "Ayesha", phone: "12345" } }],
    ["contact.name", { contact: { name: " ", phone: "03001234567" } }],
    ["fulfilment.address", { fulfilment: { ...DELIVERY, address: "" } }],
    ["lines", { lines: [] }],
  ])("%s is wrong", async (path, change) => refused(await order(change), 422, { errors: [{ path }] }));
});

describe("GET /v1/orders/options", () => {
  const options = async () => (await request(started.server).get("/v1/orders/options")).body;

  test("offers what is switched on and works, and where delivery starts", async () => {
    const cash = { capPaisa: 10_000_000, codeRequired: false };
    expect(await options()).toEqual({ paymentMethods: ["COD"], cash, delivery: { center: { lat: 31.52, lng: 74.35 }, maxRadiusKm: 10 } });
    await database.db.shopSettings.updateMany({ data: { paymentMethods: ["JAZZCASH", "CARD"] } });
    await database.db.branch.updateMany({ data: { lat: null, lng: null } });
    expect(await options()).toEqual({ paymentMethods: ["CARD"], cash, delivery: null });
  });
});

describe("the receipt", () => {
  const receipt = (code: string, phone: string) => request(started.server).post(`/v1/orders/${code}/receipt`).send({ phone });

  test("shows the order to whoever has its phone number, without personal details", async () => {
    const { code, totalPaisa } = (await place(await order())).body;
    const response = await receipt(code.toLowerCase(), "0300 1234567");
    expect(response.status).toBe(200);
    expect(orderReceiptResponseSchema.parse(response.body)).toEqual(response.body);
    expect(response.body).toMatchObject({ code, totalPaisa, items: [{ name: "Guji Natural, Ethiopia", qty: 2 }] });
    expect(JSON.stringify(response.body)).not.toMatch(/Ayesha|1234567/);
  });

  test("a wrong phone and an unknown code get the same answer", async () => {
    const { code } = (await place(await order())).body;
    const [wrongPhone, noOrder] = [await receipt(code, "03017654321"), await receipt("SC-ZZZZZZ", "03001234567")];
    expect([wrongPhone.status, noOrder.status]).toEqual([404, 404]);
    expect(wrongPhone.body.detail).toBe(noOrder.body.detail);
    expect((await receipt("SC-1", "03001234567")).status).toBe(422);
  });
});

test("the phone and address stay out of the logs", async () => {
  const body = await order({ fulfilment: DELIVERY });
  await place({ ...body, reviewedTotalPaisa: body.reviewedTotalPaisa + 20_000 });
  expect(started.logs.text).toContain("/v1/orders");
  expect(started.logs.text).not.toMatch(/1234567|Main Boulevard|Ayesha/);
});
