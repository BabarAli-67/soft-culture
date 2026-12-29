import { randomUUID } from "node:crypto";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { type Dashboard, ROLES, type Settings, type StaffList, type StaffInvited } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * The dashboard, the settings and the staff screen.
 *
 * The figures are checked against a fixed set of orders whose sums are worked
 * out by hand in the comments, so a change to the SQL that quietly alters a
 * total fails here (AC-4.7-1).
 * Needs the PostgreSQL server in infra/docker-compose.yml.
 */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date = new Date("2026-12-23T07:00:00Z");

/** Wednesday noon in Karachi, five hours ahead of UTC. */
const NOON = new Date("2026-12-23T07:00:00Z");
const PASSWORD = "a-long-enough-test-password";
const passes = new Map<string, string>();

const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

const api = () => request(started.server);
const as = (role: string) => passes.get(role) ?? "";
const read = (path: string, role = "super_admin") => api().get(path).set("Authorization", `Bearer ${as(role)}`);
const send = (method: "post" | "put" | "delete", path: string, role = "super_admin") =>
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
  await database.db.auditLog.deleteMany({});
  await seedCatalogue(database.db);
});

async function branchId(): Promise<string> {
  const branch = await database.db.branch.findFirstOrThrow({ select: { id: true } });
  return branch.id;
}

/** The customer every made-up order belongs to. */
async function customerId(): Promise<string> {
  const branch = await branchId();
  const found = await database.db.customer.findFirst({ where: { branchId: branch }, select: { id: true } });
  if (found) return found.id;
  const made = await database.db.customer.create({
    data: { branchId: branch, name: "A regular", phoneE164: "+923001234567" },
    select: { id: true },
  });
  return made.id;
}

interface Fake {
  /** Paisa. */
  total: number;
  /** When it was placed, as an instant. */
  at: Date;
  status?: "PLACED" | "DELIVERED" | "PICKED_UP" | "CANCELLED" | "PENDING_PAYMENT" | "PREPARING";
  /** Lines, as product slug and quantity. Priced at `total` divided between them. */
  lines?: { slug: string; qty: number; linePaisa: number; costPaisa: number }[];
}

/** An order written straight into the database, so a test can place it on any day. */
async function order(fake: Fake): Promise<string> {
  const branch = await branchId();
  const customer = await customerId();
  const status = fake.status ?? "DELIVERED";
  const code = `SC-${randomUUID().slice(0, 6).toUpperCase()}`;
  const made = await database.db.order.create({
    data: {
      branchId: branch,
      customerId: customer,
      code,
      status,
      type: "PICKUP",
      paymentMethod: "COD",
      paymentStatus: status === "PENDING_PAYMENT" ? "UNPAID" : "COD_PENDING",
      subtotalPaisa: BigInt(fake.total),
      taxPaisa: 0n,
      deliveryFeePaisa: 0n,
      discountPaisa: 0n,
      totalPaisa: BigInt(fake.total),
      placedAt: status === "PENDING_PAYMENT" ? null : fake.at,
      createdAt: fake.at,
    },
    select: { id: true },
  });

  for (const line of fake.lines ?? []) {
    const product = await database.db.product.findFirstOrThrow({ where: { slug: line.slug }, select: { id: true, name: true } });
    await database.db.orderItem.create({
      data: {
        orderId: made.id,
        productId: product.id,
        nameSnapshot: product.name,
        unitPricePaisa: BigInt(Math.round(line.linePaisa / line.qty)),
        qty: line.qty,
        lineTotalPaisa: BigInt(line.linePaisa),
        optionsSnapshot: [],
        // What the materials for this line cost, the way placement writes it.
        materialsSnapshot: [{ materialId: randomUUID(), name: "Beans", unit: "g", perOne: 18, amount: 18 * line.qty, costPerUnitPaisa: 1, costPaisa: line.costPaisa }],
      },
    });
  }
  return code;
}

const dashboard = async (query = "range=today"): Promise<Dashboard> => {
  const answer = await read(`/v1/admin/reports/dashboard?${query}`).expect(200);
  return answer.body as Dashboard;
};

/* ============================================================ the figures */

describe("the sales cards", () => {
  /**
   * The fixed dataset. Karachi midnight is 19:00 UTC the evening before, so an
   * order at 06:00 UTC on the 23rd belongs to the 23rd, and one at 18:00 UTC on
   * the 22nd belongs to the 22nd.
   *
   *   today      23 Dec   120000 + 80000            = 200000
   *   yesterday  22 Dec   50000                     =  50000
   *   five days  18 Dec   30000                     =  30000
   *   forty days 13 Nov   99000                     =  99000
   *   cancelled  23 Dec   700000, and counts nowhere
   *   unpaid     23 Dec   400000, and counts nowhere
   */
  beforeEach(async () => {
    await order({ total: 120_000, at: new Date("2026-12-23T06:00:00Z") });
    await order({ total: 80_000, at: new Date("2026-12-23T08:00:00Z"), status: "PICKED_UP" });
    await order({ total: 50_000, at: new Date("2026-12-22T18:00:00Z") });
    await order({ total: 30_000, at: new Date("2026-12-18T09:00:00Z") });
    await order({ total: 99_000, at: new Date("2026-11-13T09:00:00Z") });
    await order({ total: 700_000, at: new Date("2026-12-23T06:30:00Z"), status: "CANCELLED" });
    await order({ total: 400_000, at: new Date("2026-12-23T06:30:00Z"), status: "PENDING_PAYMENT" });
  });

  test("today is the two orders placed since Karachi midnight", async () => {
    const { sales } = await dashboard();
    expect(sales.todayPaisa).toBe(200_000);
  });

  test("seven days reaches back to the 17th, so it adds today, yesterday and the 18th", async () => {
    // 200000 + 50000 + 30000 = 280000
    const { sales } = await dashboard();
    expect(sales.last7Paisa).toBe(280_000);
  });

  test("thirty days reaches back to 24 November, so the November order is out", async () => {
    const { sales } = await dashboard();
    expect(sales.last30Paisa).toBe(280_000);
  });

  test("all time is every order that brought money in", async () => {
    // 200000 + 50000 + 30000 + 99000 = 379000
    const { sales } = await dashboard();
    expect(sales.allTimePaisa).toBe(379_000);
  });

  test("a cancelled order and an unpaid one are in no card at all", async () => {
    const { sales } = await dashboard();
    expect(sales.allTimePaisa).not.toBe(379_000 + 700_000);
    expect(sales.allTimePaisa).toBe(379_000);
  });

  test("the cards do not move when the date filter does", async () => {
    const wide = await dashboard("range=30d");
    expect(wide.sales.todayPaisa).toBe(200_000);
    expect(wide.sales.allTimePaisa).toBe(379_000);
  });
});

describe("the counts and the average", () => {
  beforeEach(async () => {
    await order({ total: 100_000, at: new Date("2026-12-23T06:00:00Z"), status: "DELIVERED" });
    await order({ total: 60_000, at: new Date("2026-12-23T06:10:00Z"), status: "PICKED_UP" });
    await order({ total: 40_000, at: new Date("2026-12-23T06:20:00Z"), status: "PREPARING" });
    await order({ total: 10_000, at: new Date("2026-12-23T06:30:00Z"), status: "PLACED" });
    await order({ total: 90_000, at: new Date("2026-12-23T06:40:00Z"), status: "CANCELLED" });
  });

  test("counts what is still being made, what is finished and what fell away", async () => {
    const { counts } = await dashboard();
    expect(counts).toMatchObject({ pending: 2, completed: 2, cancelled: 1 });
  });

  test("averages the orders that brought money in, and nothing else", async () => {
    // (100000 + 60000 + 40000 + 10000) / 4 = 52500
    const { counts, takings } = await dashboard();
    expect(takings.now).toBe(210_000);
    expect(counts.averageOrderPaisa).toBe(52_500);
  });

  test("an empty day averages nothing rather than dividing by nothing", async () => {
    await database.db.order.deleteMany({});
    const { counts } = await dashboard();
    expect(counts.averageOrderPaisa).toBe(0);
  });
});

describe("against the stretch before", () => {
  beforeEach(async () => {
    // Today 150000, yesterday 100000: half as much again.
    await order({ total: 150_000, at: new Date("2026-12-23T06:00:00Z") });
    await order({ total: 100_000, at: new Date("2026-12-22T06:00:00Z") });
  });

  test("compares today with yesterday", async () => {
    const { takings } = await dashboard();
    expect(takings).toEqual({ now: 150_000, before: 100_000, changePercent: 50 });
  });

  test("says nothing rather than infinity when there was nothing before", async () => {
    await database.db.order.deleteMany({ where: { placedAt: { lt: new Date("2026-12-22T19:00:00Z") } } });
    const { takings } = await dashboard();
    expect(takings).toEqual({ now: 150_000, before: 0, changePercent: null });
  });

  test("counts orders the same way", async () => {
    const { orders } = await dashboard();
    expect(orders).toEqual({ now: 1, before: 1, changePercent: 0 });
  });
});

describe("the chart", () => {
  beforeEach(async () => {
    await order({ total: 150_000, at: new Date("2026-12-23T06:00:00Z") });
    await order({ total: 20_000, at: new Date("2026-12-21T06:00:00Z") });
  });

  test("has a bar for every day in the range, quiet ones included", async () => {
    const { chart } = await dashboard("range=7d");
    expect(chart).toHaveLength(7);
    expect(chart.map((point) => point.day)).toEqual([
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
    ]);
  });

  test("puts each order on the day it was placed, where the shop is", async () => {
    const { chart } = await dashboard("range=7d");
    const byDay = new Map(chart.map((point) => [point.day, point.takingsPaisa]));
    expect(byDay.get("2026-12-23")).toBe(150_000);
    expect(byDay.get("2026-12-21")).toBe(20_000);
    expect(byDay.get("2026-12-22")).toBe(0);
  });

  test("lines the stretch before up day for day", async () => {
    // Seven days back from the 21st is the 14th.
    await order({ total: 77_000, at: new Date("2026-12-14T06:00:00Z") });
    const { chart } = await dashboard("range=7d");
    const on21 = chart.find((point) => point.day === "2026-12-21");
    expect(on21?.beforePaisa).toBe(77_000);
  });
});

describe("the top sellers", () => {
  beforeEach(async () => {
    // Two lattes at 45000 each costing 12000 each, one filter at 30000 costing 5000.
    await order({
      total: 120_000,
      at: new Date("2026-12-23T06:00:00Z"),
      lines: [
        { slug: "iced-caramel-latte", qty: 2, linePaisa: 90_000, costPaisa: 24_000 },
        { slug: "guji-natural", qty: 1, linePaisa: 30_000, costPaisa: 5_000 },
      ],
    });
  });

  test("adds up what sold, what it earned and what it cost", async () => {
    const { topSellers } = await dashboard();
    const latte = topSellers.find((row) => row.name.includes("Latte"));
    // 90000 earned, 24000 of materials, so 66000 profit, a margin of 73.3%.
    expect(latte).toMatchObject({ qty: 2, revenuePaisa: 90_000, costPaisa: 24_000, profitPaisa: 66_000, marginPercent: 73.3 });
  });

  test("puts the biggest earner first", async () => {
    const { topSellers } = await dashboard();
    expect(topSellers[0]?.revenuePaisa).toBe(90_000);
    expect(topSellers[1]?.revenuePaisa).toBe(30_000);
  });

  test("a line placed before recipes existed counts as costing nothing, not as broken", async () => {
    await database.db.$executeRaw`UPDATE "order_items" SET "materialsSnapshot" = NULL`;
    const { topSellers } = await dashboard();
    expect(topSellers[0]).toMatchObject({ costPaisa: 0, profitPaisa: 90_000 });
  });
});

describe("the two tabs", () => {
  test("recent orders are the newest ten, whatever the date filter says", async () => {
    await order({ total: 10_000, at: new Date("2026-11-01T06:00:00Z") });
    const { recentOrders } = await dashboard("range=today");
    expect(recentOrders).toHaveLength(1);
    expect(recentOrders[0]).toMatchObject({ totalPaisa: 10_000, customer: "A regular" });
  });

  test("low stock is whatever has an open warning, emptiest first", async () => {
    const branch = await branchId();
    const beans = await database.db.rawMaterial.create({
      data: { branchId: branch, name: "House beans", unit: "G", costPerUnitPaisa: 2n, lowStockAt: "500", onHand: "100" },
    });
    const milk = await database.db.rawMaterial.create({
      data: { branchId: branch, name: "Whole milk", unit: "ML", costPerUnitPaisa: 1n, lowStockAt: "1000", onHand: "50" },
    });
    await database.db.stockAlert.createMany({
      data: [
        { branchId: branch, materialId: beans.id, onHand: "100", lowStockAt: "500", raisedAt: now },
        { branchId: branch, materialId: milk.id, onHand: "50", lowStockAt: "1000", raisedAt: now },
      ],
    });
    const { lowStock } = await dashboard();
    expect(lowStock.map((row) => row.name)).toEqual(["Whole milk", "House beans"]);
    expect(lowStock[0]).toMatchObject({ onHand: 50, lowStockAt: 1_000, unit: "ml" });
  });
});

describe("the date filter itself", () => {
  test("a custom range covers the days asked for", async () => {
    await order({ total: 10_000, at: new Date("2026-12-10T06:00:00Z") });
    const answer = await dashboard("range=custom&from=2026-12-09&to=2026-12-11");
    expect(answer).toMatchObject({ from: "2026-12-09", to: "2026-12-11" });
    expect(answer.takings.now).toBe(10_000);
    expect(answer.chart).toHaveLength(3);
  });

  test("refuses a range longer than a year and a leap day", async () => {
    await read("/v1/admin/reports/dashboard?range=custom&from=2025-01-01&to=2026-12-31").expect(400);
  });

  test("refuses a last day before the first", async () => {
    await read("/v1/admin/reports/dashboard?range=custom&from=2026-12-11&to=2026-12-09").expect(400);
  });

  test("a cashier may not see the dashboard at all", async () => {
    await read("/v1/admin/reports/dashboard?range=today", "cashier").expect(403);
  });

  test("a manager may", async () => {
    await read("/v1/admin/reports/dashboard?range=today", "manager").expect(200);
  });
});

/* =========================================================== the settings */

const settings = async (): Promise<Settings> => {
  const answer = await read("/v1/admin/settings").expect(200);
  return answer.body as Settings;
};

describe("brand and settings", () => {
  test("reads the shop back with its hours and what it charges", async () => {
    const found = await settings();
    expect(found.timezone).toBe("Asia/Karachi");
    expect(found.currency).toBe("PKR");
    expect(found.hours.length).toBeGreaterThan(0);
    expect(found.trading.paymentMethods).toContain("COD");
  });

  test("saves the outlet details", async () => {
    const answer = await send("put", "/v1/admin/settings/brand")
      .send({
        branchName: "Soft Culture Clifton",
        brandName: "Soft Culture",
        outletAddress: "24th Street, Clifton, Karachi",
        outletPhone: "+92 21 1234567",
        supportEmail: "hello@softculture.pk",
        lat: 24.8138,
        lng: 67.0299,
      })
      .expect(200);
    const saved = answer.body as Settings;
    expect(saved.brand).toMatchObject({ branchName: "Soft Culture Clifton", brandName: "Soft Culture", outletPhone: "+92 21 1234567" });
    expect(saved.brand.lat).toBeCloseTo(24.8138, 4);
  });

  test("refuses an address that is not an email", async () => {
    await send("put", "/v1/admin/settings/brand")
      .send({ branchName: "Soft Culture", supportEmail: "not-an-email" })
      .expect(422);
  });

  test("saves tax, delivery, the ways to pay and the cash limit", async () => {
    const answer = await send("put", "/v1/admin/settings/trading")
      .send({
        taxBps: 1_700,
        deliveryRatePaisa: 6_000,
        maxRadiusKm: 8.5,
        minDeliveryFeePaisa: 4_000,
        freeDeliveryOverPaisa: 300_000,
        paymentMethods: ["COD", "CARD"],
        codCapPaisa: 500_000,
        codOtpRequired: true,
        prepTargetMinutes: 12,
        activeStations: 2,
        deductionTrigger: "ON_PREPARING",
        stockReservePercent: 15,
      })
      .expect(200);
    expect((answer.body as Settings).trading).toMatchObject({
      taxBps: 1_700,
      codCapPaisa: 500_000,
      codOtpRequired: true,
      deductionTrigger: "ON_PREPARING",
      stockReservePercent: 15,
    });
  });

  test("refuses a shop with no way to pay at all", async () => {
    await send("put", "/v1/admin/settings/trading")
      .send({ taxBps: 1_600, deliveryRatePaisa: 5_000, maxRadiusKm: 8, paymentMethods: [], codCapPaisa: 500_000, codOtpRequired: false, prepTargetMinutes: 12, activeStations: 1, deductionTrigger: "ON_COMPLETED", stockReservePercent: 10 })
      .expect(422);
  });

  test("saves the whole week of hours at once", async () => {
    const rows = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensAt: "08:00", closesAt: "20:00" }));
    const answer = await send("put", "/v1/admin/settings/hours").send({ rows }).expect(200);
    const saved = (answer.body as Settings).hours;
    expect(saved).toHaveLength(5);
    expect(saved[0]).toMatchObject({ weekday: 1, opensAt: "08:00", closesAt: "20:00" });
  });

  test("refuses hours that close before they open", async () => {
    await send("put", "/v1/admin/settings/hours")
      .send({ rows: [{ weekday: 1, opensAt: "20:00", closesAt: "08:00" }] })
      .expect(422);
  });

  test("shuts the shop now, and the website is told", async () => {
    await send("put", "/v1/admin/settings/open-now").send({ isOpen: false, until: null }).expect(200);
    const status = await api().get("/v1/shop/status").expect(200);
    expect((status.body as { isOpen: boolean }).isOpen).toBe(false);
  });

  test("puts the shop back on its weekly hours", async () => {
    await send("put", "/v1/admin/settings/open-now").send({ isOpen: false, until: null }).expect(200);
    await send("put", "/v1/admin/settings/open-now").send({ isOpen: null, until: null }).expect(200);
    const status = await api().get("/v1/shop/status").expect(200);
    expect((status.body as { isOpen: boolean }).isOpen).toBe(true);
  });

  test("a holiday closes the shop on its days", async () => {
    await send("post", "/v1/admin/settings/closures")
      .send({ startsOn: "2026-12-23", endsOn: "2026-12-25", reason: "Quaid-e-Azam day" })
      .expect(201);
    const status = await api().get("/v1/shop/status").expect(200);
    expect((status.body as { isOpen: boolean; reason: string }).isOpen).toBe(false);
    expect((status.body as { reason: string }).reason).toBe("HOLIDAY");
  });

  test("and the shop opens again once the holiday is taken off", async () => {
    const made = await send("post", "/v1/admin/settings/closures")
      .send({ startsOn: "2026-12-23", endsOn: "2026-12-23", reason: "Stocktake" })
      .expect(201);
    const { id } = made.body as { id: string };
    await send("delete", `/v1/admin/settings/closures/${id}`).expect(204);
    const status = await api().get("/v1/shop/status").expect(200);
    expect((status.body as { isOpen: boolean }).isOpen).toBe(true);
  });

  test("refuses a holiday that ends before it starts", async () => {
    await send("post", "/v1/admin/settings/closures")
      .send({ startsOn: "2026-12-25", endsOn: "2026-12-23", reason: "Backwards" })
      .expect(422);
  });

  test("saves what a message says", async () => {
    const answer = await send("put", "/v1/admin/settings/templates")
      .send({ event: "order_ready", channel: "sms", body: "Hi {name}, order {code} is ready at {shop}.", isActive: true })
      .expect(200);
    expect(answer.body).toMatchObject({ event: "order_ready", channel: "sms", isActive: true });
  });

  test("refuses a message that mentions something it cannot fill in", async () => {
    await send("put", "/v1/admin/settings/templates")
      .send({ event: "order_ready", channel: "sms", body: "Hi {customer_first_name}, it is ready." })
      .expect(422);
  });

  test("a manager may not see the settings at all", async () => {
    await read("/v1/admin/settings", "manager").expect(403);
    await send("put", "/v1/admin/settings/trading", "manager").send({}).expect(403);
  });

  test("every change is written to the audit trail", async () => {
    await send("put", "/v1/admin/settings/brand").send({ branchName: "Soft Culture Clifton" }).expect(200);
    const rows = await database.db.auditLog.findMany({ where: { action: "settings.brand_changed" } });
    expect(rows).toHaveLength(1);
  });
});

/* ============================================================== the staff */

describe("staff and roles", () => {
  test("lists everybody who works here", async () => {
    const answer = await read("/v1/admin/staff").expect(200);
    const { staff } = answer.body as StaffList;
    expect(staff.map((row) => row.role)).toEqual(expect.arrayContaining([...ROLES]));
  });

  test("adds a person and gives a one-time password back once", async () => {
    const answer = await send("post", "/v1/admin/staff")
      .send({ email: "New.Barista@softculture.pk", name: "A new barista", role: "cashier" })
      .expect(201);
    const { staff, oneTimePassword } = answer.body as StaffInvited;
    expect(staff).toMatchObject({ email: "new.barista@softculture.pk", role: "cashier", isActive: true, mustChangePassword: true });
    expect(oneTimePassword.length).toBeGreaterThanOrEqual(12);
    // Never the password itself in the trail.
    const [note] = await database.db.auditLog.findMany({ where: { action: "staff.added" } });
    expect(JSON.stringify(note?.after)).not.toContain(oneTimePassword);
  });

  test("refuses a second person on the same email", async () => {
    await send("post", "/v1/admin/staff").send({ email: "twice@softculture.pk", name: "First", role: "cashier" }).expect(201);
    await send("post", "/v1/admin/staff").send({ email: "twice@softculture.pk", name: "Second", role: "kitchen" }).expect(409);
  });

  test("the one-time password signs them in, and the list shows it is still their first one", async () => {
    const answer = await send("post", "/v1/admin/staff")
      .send({ email: "first.login@softculture.pk", name: "A new hand", role: "cashier" })
      .expect(201);
    const { staff, oneTimePassword } = answer.body as StaffInvited;
    await api().post("/v1/admin/auth/login").send({ email: "first.login@softculture.pk", password: oneTimePassword }).expect(200);
    const after = await read("/v1/admin/staff").expect(200);
    expect((after.body as StaffList).staff.find((row) => row.id === staff.id)?.mustChangePassword).toBe(true);
  });

  test("changes what somebody may do", async () => {
    const made = await send("post", "/v1/admin/staff").send({ email: "promote@softculture.pk", name: "To promote", role: "cashier" }).expect(201);
    const { staff } = made.body as StaffInvited;
    await send("put", `/v1/admin/staff/${staff.id}/role`).send({ role: "manager" }).expect(204);
    const after = await read("/v1/admin/staff").expect(200);
    expect((after.body as StaffList).staff.find((row) => row.id === staff.id)?.role).toBe("manager");
  });

  test("switching somebody off closes the sessions they have open", async () => {
    const email = "leaver@softculture.pk";
    const made = await send("post", "/v1/admin/staff").send({ email, name: "A leaver", role: "cashier" }).expect(201);
    const { staff, oneTimePassword } = made.body as StaffInvited;
    await api().post("/v1/admin/auth/login").send({ email, password: oneTimePassword }).expect(200);

    await send("put", `/v1/admin/staff/${staff.id}/active`).send({ isActive: false }).expect(204);
    const open = await database.db.refreshToken.count({ where: { userId: staff.id, revokedAt: null } });
    expect(open).toBe(0);
  });

  test("and switching them back on again", async () => {
    const made = await send("post", "/v1/admin/staff").send({ email: "returner@softculture.pk", name: "A returner", role: "cashier" }).expect(201);
    const { staff } = made.body as StaffInvited;
    await send("put", `/v1/admin/staff/${staff.id}/active`).send({ isActive: false }).expect(204);
    await send("put", `/v1/admin/staff/${staff.id}/active`).send({ isActive: true }).expect(204);
    const after = await read("/v1/admin/staff").expect(200);
    expect((after.body as StaffList).staff.find((row) => row.id === staff.id)?.isActive).toBe(true);
  });

  test("reads their action history, newest first", async () => {
    await send("post", "/v1/admin/staff").send({ email: "history@softculture.pk", name: "In the history", role: "cashier" }).expect(201);
    const answer = await read("/v1/admin/staff/history?take=5").expect(200);
    const { rows } = answer.body as { rows: { action: string; by: string | null }[] };
    expect(rows[0]).toMatchObject({ action: "staff.added", by: "A super_admin" });
  });

  test("the history can be narrowed to one person and one kind of action", async () => {
    await send("put", "/v1/admin/settings/brand").send({ branchName: "Soft Culture" }).expect(200);
    await send("post", "/v1/admin/staff").send({ email: "narrow@softculture.pk", name: "Narrow", role: "cashier" }).expect(201);
    const answer = await read("/v1/admin/staff/history?action=settings").expect(200);
    const { rows } = answer.body as { rows: { action: string }[] };
    expect(rows.every((row) => row.action.startsWith("settings"))).toBe(true);
    expect(rows.length).toBeGreaterThan(0);
  });

  test("a manager may not touch the staff list", async () => {
    await read("/v1/admin/staff", "manager").expect(403);
    await send("post", "/v1/admin/staff", "manager").send({ email: "nope@softculture.pk", name: "Nope", role: "cashier" }).expect(403);
  });
});
