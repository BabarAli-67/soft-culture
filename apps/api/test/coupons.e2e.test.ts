import { randomUUID } from "node:crypto";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { type CouponList, type RedemptionList, ROLES } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { OrdersService } from "../src/modules/orders/orders.service.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * Discount codes: what a code takes off, who may use it, and what
 * happens when two people reach for the last use at the same moment.
 *
 * The figures are checked against sums worked out by hand in the comments.
 * Needs the PostgreSQL server in infra/docker-compose.yml.
 */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date = new Date("2026-12-23T07:00:00Z");

/** Wednesday noon in Karachi. The seeded hours are 7:00 to 19:00. */
const NOON = new Date("2026-12-23T07:00:00Z");
const PHONE = "+923001234567";
const OTHER_PHONE = "+923009999999";
const PASSWORD = "a-long-enough-test-password";
const passes = new Map<string, string>();

const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

const api = () => request(started.server);
const as = (role: string) => passes.get(role) ?? "";
const read = (path: string, role = "super_admin") => api().get(path).set("Authorization", `Bearer ${as(role)}`);
const send = (method: "post" | "put", path: string, role = "super_admin") =>
  api()[method](path).set("Authorization", `Bearer ${as(role)}`);

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: { DATABASE_URL: database.url },
    override: (builder) =>
      builder
        .overrideProvider(REDIS)
        .useValue(offlineRedis)
        .overrideProvider(RedisThrottlerStorage)
        .useValue(storage)
        .overrideProvider(Clock)
        .useValue({ now: () => now }),
  });
  await seedRbac(database.db);
  for (const role of ROLES) {
    const email = `${role}@example.com`;
    await makeStaff(database.db, { email, name: `A ${role}`, role, password: PASSWORD });
    const answer = await api().post("/v1/admin/auth/login").send({ email, password: PASSWORD }).expect(200);
    passes.set(role, (answer.body as { accessToken: string }).accessToken);
  }
}, 120_000);

afterAll(async () => {
  await started.app.close();
  await database.drop();
});

beforeEach(async () => {
  now = NOON;
  await database.db.$executeRaw`TRUNCATE branches, idempotency_keys CASCADE`;
  await seedCatalogue(database.db);
  // These tests pay cash, and the drinks here cost more than the seeded cash
  // limit allows. The limit is SC-3.x's business, not a coupon's.
  await database.db.shopSettings.updateMany({ data: { codCapPaisa: 100_000_000n } });
});

/** The terms of a code, with sensible defaults for whatever a test does not care about. */
const terms = (over: Record<string, unknown> = {}) => ({
  code: "SAVE20",
  kind: "PERCENT",
  // Basis points: 2000 is 20%.
  value: 2000,
  minOrderPaisa: 0,
  maxDiscountPaisa: null,
  totalCap: null,
  perCustomerCap: null,
  startsAt: "2026-12-01T00:00:00+05:00",
  endsAt: "2026-12-31T23:59:59+05:00",
  scope: "ALL",
  categoryIds: [],
  productIds: [],
  firstOrderOnly: false,
  stackable: false,
  ...over,
});

const add = async (over: Record<string, unknown> = {}): Promise<CouponList> => {
  const answer = await send("post", "/v1/admin/coupons?branch=main").send(terms(over)).expect(201);
  return answer.body as CouponList;
};

/** What the server says a cart comes to, with a code or without one. */
async function quote(options: { couponCode?: string; phone?: string; qty?: number } = {}) {
  const { id } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
  const body: Record<string, unknown> = {
    lines: [{ productId: id, optionIds: [], qty: options.qty ?? 2 }],
    fulfilment: { type: "PICKUP" },
  };
  if (options.couponCode !== undefined) body.couponCode = options.couponCode;
  if (options.phone !== undefined) body.phone = options.phone;
  const answer = await api().post("/v1/cart/quote").send(body).expect(200);
  return answer.body as {
    subtotalPaisa: number;
    discountPaisa: number;
    totalPaisa: number;
    coupon?: { ok: boolean; code: string; why?: string; says: string; discountPaisa?: number };
  };
}

/** Places a cash order, which is PLACED at once. Returns its code. */
async function place(options: { couponCode?: string; phone?: string; qty?: number } = {}): Promise<string> {
  const { id } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
  const phone = options.phone ?? PHONE;
  const lines = [{ productId: id, optionIds: [], qty: options.qty ?? 2 }];
  const fulfilment = { type: "PICKUP" };
  const priced = await quote({ ...options, phone });
  const body: Record<string, unknown> = {
    contact: { name: "Ayesha", phone },
    fulfilment,
    lines,
    paymentMethod: "COD",
    reviewedTotalPaisa: priced.totalPaisa,
  };
  if (options.couponCode !== undefined) body.couponCode = options.couponCode;

  const answer = await api().post("/v1/orders").set("Idempotency-Key", randomUUID()).send(body);
  if (answer.status !== 201) throw new Error(`place: ${answer.status} ${JSON.stringify(answer.body)}`);
  return (answer.body as { code: string }).code;
}

const usedOf = async (code = "SAVE20"): Promise<number> => {
  const row = await database.db.coupon.findFirstOrThrow({ where: { code }, select: { used: true } });
  return row.used;
};

describe("what a code takes off", () => {
  test("a share comes off the line totals, and the total falls by just that much", async () => {
    await add();
    const plain = await quote();
    const off = await quote({ couponCode: "SAVE20" });

    // 20% of the drinks, and nothing else changed.
    expect(off.discountPaisa).toBe(Math.round(plain.subtotalPaisa * 0.2));
    expect(off.totalPaisa).toBe(plain.totalPaisa - off.discountPaisa);
    expect(off.coupon?.ok).toBe(true);
  });

  test("a ceiling stops a share from taking off more than it should", async () => {
    await add({ maxDiscountPaisa: 5000 });
    const off = await quote({ couponCode: "SAVE20" });
    expect(off.discountPaisa).toBe(5000);
  });

  test("a fixed amount comes off as it stands", async () => {
    await add({ code: "FLAT100", kind: "FIXED", value: 10_000 });
    const off = await quote({ couponCode: "FLAT100" });
    expect(off.discountPaisa).toBe(10_000);
  });

  test("the add-ons on a line are part of what the share is worked out on", async () => {
    await add();
    // Whichever drink in the seeded menu has an add-on that costs something.
    const products = await database.db.product.findMany({
      where: { isAvailable: true, isArchived: false },
      include: { addOnGroups: { include: { group: { include: { options: true } } } } },
    });
    const found = products
      .flatMap((one) => one.addOnGroups.flatMap((link) => link.group.options.map((option) => ({ product: one, option }))))
      .find(({ option }) => Number(option.pricePaisa) > 0 && option.isAvailable && !option.isArchived);
    if (found === undefined) throw new Error("No paid add-on in the seeded menu");
    const { product, option } = found;

    const { id } = product;
    const body = { lines: [{ productId: id, optionIds: [option.id], qty: 1 }], fulfilment: { type: "PICKUP" }, couponCode: "SAVE20" };
    const answer = await api().post("/v1/cart/quote").send(body).expect(200);
    const priced = answer.body as { subtotalPaisa: number; discountPaisa: number };

    // The add-on is inside the line total, so the share is taken on both together.
    expect(priced.subtotalPaisa).toBe(Number(product.basePricePaisa) + Number(option.pricePaisa));
    expect(priced.discountPaisa).toBe(Math.round(priced.subtotalPaisa * 0.2));
  });
});

describe("a typed code", () => {
  test("spaces and small letters do not matter", async () => {
    await add();
    for (const typed of ["SAVE20", "save20", " save 20 ", "Save20"]) {
      const off = await quote({ couponCode: typed });
      expect(off.coupon?.code).toBe("SAVE20");
      expect(off.discountPaisa).toBeGreaterThan(0);
    }
  });

  test("a code nobody has heard of is refused, in words", async () => {
    const off = await quote({ couponCode: "NOPE99" });
    expect(off.coupon?.ok).toBe(false);
    expect(off.coupon?.why).toBe("NO_SUCH_CODE");
    expect(off.discountPaisa).toBe(0);
  });

  test("a code is refused outside its dates and while it is switched off", async () => {
    const made = await add({ startsAt: "2027-01-01T00:00:00+05:00", endsAt: "2027-01-31T23:59:59+05:00" });
    expect((await quote({ couponCode: "SAVE20" })).coupon?.why).toBe("NOT_STARTED");

    const id = made.coupons[0]?.id ?? "";
    await database.db.coupon.update({
      where: { id },
      data: { startsAt: new Date("2026-12-01T00:00:00Z"), endsAt: new Date("2026-12-31T00:00:00Z"), isActive: false },
    });
    expect((await quote({ couponCode: "SAVE20" })).coupon?.why).toBe("SWITCHED_OFF");
  });

  test("a code is refused under its smallest order", async () => {
    await add({ minOrderPaisa: 10_000_000 });
    const off = await quote({ couponCode: "SAVE20" });
    expect(off.coupon?.why).toBe("ORDER_TOO_SMALL");
    expect(off.discountPaisa).toBe(0);
  });
});

describe("how often a code may be used", () => {
  test("a code at its total limit is refused", async () => {
    await add({ totalCap: 1 });
    await place({ couponCode: "SAVE20" });
    expect(await usedOf()).toBe(1);

    const off = await quote({ couponCode: "SAVE20" });
    expect(off.coupon?.why).toBe("ALL_USED");
  });

  test("two orders at the same moment take only the one use that was left", async () => {
    await add({ totalCap: 1 });

    // Both are priced before either is placed, so both believe the code works.
    const [first, second] = await Promise.allSettled([
      place({ couponCode: "SAVE20", phone: PHONE }),
      place({ couponCode: "SAVE20", phone: OTHER_PHONE }),
    ]);

    // One got the discount; the other was asked to confirm a total without it.
    const won = [first, second].filter((one) => one.status === "fulfilled");
    expect(won.length).toBeGreaterThanOrEqual(1);
    expect(await usedOf()).toBe(1);
    expect(await database.db.redemption.count()).toBe(1);
  });

  test("the per-customer limit is counted by phone number", async () => {
    await add({ perCustomerCap: 1 });
    await place({ couponCode: "SAVE20", phone: PHONE });

    // The same phone is refused.
    expect((await quote({ couponCode: "SAVE20", phone: PHONE })).coupon?.why).toBe("YOU_HAVE_USED_IT");
    // Somebody else is not.
    expect((await quote({ couponCode: "SAVE20", phone: OTHER_PHONE })).coupon?.ok).toBe(true);
  });

  test("a first-order code is refused to somebody who has ordered before", async () => {
    await add({ code: "WELCOME", firstOrderOnly: true });
    expect((await quote({ couponCode: "WELCOME", phone: PHONE })).coupon?.ok).toBe(true);

    await place({ phone: PHONE });
    expect((await quote({ couponCode: "WELCOME", phone: PHONE })).coupon?.why).toBe("FIRST_ORDER_ONLY");
  });
});

describe("cancelling", () => {
  test("a cancelled order gives the use back", async () => {
    await add({ totalCap: 1 });
    const code = await place({ couponCode: "SAVE20" });
    expect(await usedOf()).toBe(1);
    expect((await quote({ couponCode: "SAVE20" })).coupon?.why).toBe("ALL_USED");

    await started.app.get(OrdersService).move(code, "CANCELLED", "system", { force: true });

    expect(await usedOf()).toBe(0);
    expect(await database.db.redemption.count()).toBe(0);
    expect((await quote({ couponCode: "SAVE20" })).coupon?.ok).toBe(true);
  });
});

describe("the panel", () => {
  test("a code is saved, listed, switched off, and its uses are shown", async () => {
    await add({ totalCap: 3, perCustomerCap: 1 });
    const orderCode = await place({ couponCode: "SAVE20" });

    const listed = (await read("/v1/admin/coupons?branch=main").expect(200)).body as CouponList;
    expect(listed.coupons).toHaveLength(1);
    expect(listed.coupons[0]?.used).toBe(1);

    const id = listed.coupons[0]?.id ?? "";
    const uses = (await read(`/v1/admin/coupons/${id}/uses?branch=main`).expect(200)).body as RedemptionList;
    expect(uses.redemptions).toHaveLength(1);
    expect(uses.redemptions[0]?.orderCode).toBe(orderCode);
    expect(uses.redemptions[0]?.phoneE164).toBe(PHONE);

    const after = (await send("put", `/v1/admin/coupons/${id}/active?branch=main`).send({ isActive: false }).expect(200))
      .body as CouponList;
    expect(after.coupons[0]?.isActive).toBe(false);
  });

  test("the same code cannot be added twice, however it is typed", async () => {
    await add();
    await send("post", "/v1/admin/coupons?branch=main").send(terms({ code: "save20" })).expect(409);
  });

  test("a cashier may not see or change the codes", async () => {
    await add();
    // A fresh pass: the one taken at the start of the run is for a staff row
    // that the truncation between tests has since taken away, roles included.
    await seedRbac(database.db);
    await makeStaff(database.db, { email: "cashier2@example.com", name: "A cashier", role: "cashier", password: PASSWORD });
    const login = await api().post("/v1/admin/auth/login").send({ email: "cashier2@example.com", password: PASSWORD }).expect(200);
    const pass = (login.body as { accessToken: string }).accessToken;

    await api().get("/v1/admin/coupons?branch=main").set("Authorization", `Bearer ${pass}`).expect(403);
    await api().post("/v1/admin/coupons?branch=main").set("Authorization", `Bearer ${pass}`).send(terms({ code: "CASH01" })).expect(403);
  });
});
