import { randomUUID } from "node:crypto";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { type Movements, type Reconcile, ROLES, type StockList, type StockMoveResult } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { DeductionService } from "../src/modules/inventory/deduction.service.js";
import { OrdersService } from "../src/modules/orders/orders.service.js";
import { StockJob } from "../src/modules/inventory/stock.job.js";
import { MapsProvider } from "../src/modules/delivery/maps.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * Stock that counts itself down: the ledger, the background job, the
 * warnings, and putting stock back when a sale goes away.
 * Needs the PostgreSQL server in infra/docker-compose.yml.
 */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date = new Date("2026-12-23T07:00:00Z");

/** Wednesday noon in Karachi. The seeded hours are 7:00 to 19:00. */
const NOON = new Date("2026-12-23T07:00:00Z");
const PASSWORD = "a-long-enough-test-password";
const passes = new Map<string, string>();

const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

const api = () => request(started.server);
const as = (role: string) => passes.get(role) ?? "";
const read = (path: string, role = "manager") => api().get(path).set("Authorization", `Bearer ${as(role)}`);
const send = (method: "post" | "put", path: string, role = "manager") => api()[method](path).set("Authorization", `Bearer ${as(role)}`);

function only<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`Expected at least one ${what}`);
  return row;
}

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
        .overrideProvider(MapsProvider)
        .useValue({ distanceKm: () => Promise.resolve(3.2) })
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
  await database.db.shopSettings.updateMany({ data: { codCapPaisa: 100_000_000n } });
});

/* ------------------------------------------------------------- the shop */

const deduction = () => started.app.get(DeductionService);

/** One round of the real background job, and then another, so nothing is in flight. */
async function settle(): Promise<void> {
  const job = started.app.get(StockJob);
  await job.kick();
  await job.kick();
}

async function branchId(): Promise<string> {
  const branch = await database.db.branch.findFirstOrThrow({ select: { id: true } });
  return branch.id;
}

/**
 * A material with plenty on the shelf unless told otherwise. The opening count
 * is a ledger row of its own, the way a real shop's first stocktake is.
 */
async function material(name: string, unit: "G" | "ML" | "PCS", costPerUnitPaisa: number, onHand = 10_000, lowStockAt = 500) {
  const branch = await branchId();
  const row = await database.db.rawMaterial.create({
    data: { branchId: branch, name, unit, costPerUnitPaisa: BigInt(costPerUnitPaisa), lowStockAt: String(lowStockAt), onHand: String(onHand) },
  });
  if (onHand !== 0) {
    await database.db.stockMovement.create({
      data: {
        branchId: branch,
        materialId: row.id,
        move: "ADJUSTMENT",
        amount: String(onHand),
        unitCostPaisa: BigInt(costPerUnitPaisa),
        onHandAfter: String(onHand),
        note: "Opening count",
        at: new Date(now.getTime() - 60_000),
      },
    });
  }
  return row;
}

/** A material's own rows, leaving out the opening count every test starts with. */
const salesOf = (materialId: string) => database.db.stockMovement.findMany({ where: { materialId, move: { in: ["SALE", "SALE_REVERSAL"] } }, orderBy: { at: "asc" } });
const countOf = (move: "SALE" | "SALE_REVERSAL") => database.db.stockMovement.count({ where: { move } });

async function recipeLine(productSlug: string, materialId: string, amount: number): Promise<void> {
  const product = await database.db.product.findFirstOrThrow({ where: { slug: productSlug } });
  await database.db.recipeItem.create({ data: { branchId: product.branchId, productId: product.id, materialId, amount: String(amount) } });
}

async function optionLine(groupName: string, optionName: string, materialId: string, amount: number): Promise<string> {
  const option = await database.db.addOnOption.findFirstOrThrow({ where: { name: optionName, group: { name: groupName } } });
  await database.db.addOnRecipeDelta.create({ data: { branchId: option.branchId, optionId: option.id, materialId, amount: String(amount) } });
  return option.id;
}

const onHandOf = async (id: string) => Number((await database.db.rawMaterial.findFirstOrThrow({ where: { id } })).onHand.toString());

/** The latte, the beans, the milk and the lid, as every test here knows them. */
async function kitchen() {
  const beans = await material("House beans", "G", 9);
  const milk = await material("Regular milk", "ML", 2);
  const oat = await material("Oat milk", "ML", 5);
  const lid = await material("Cup lids", "PCS", 1_200, 200, 20);
  await recipeLine("iced-caramel-latte", beans.id, 18);
  await recipeLine("iced-caramel-latte", milk.id, 180);
  await recipeLine("iced-caramel-latte", lid.id, 1);
  const almond = await optionLine("Milk", "Almond", milk.id, -180);
  await optionLine("Milk", "Almond", oat.id, 180);
  const double = await optionLine("Shots", "Double", beans.id, 18);
  // Both groups must be chosen from, so the plain latte names them too.
  const regular = await database.db.addOnOption.findFirstOrThrow({ where: { name: "Regular", group: { name: "Milk" } } });
  const single = await database.db.addOnOption.findFirstOrThrow({ where: { name: "Single", group: { name: "Shots" } } });
  return { beans, milk, oat, lid, almond, double, plain: [regular.id, single.id] };
}

/** Places a cash order for the latte and returns its code. */
async function placeLatte(optionIds: string[], qty = 1): Promise<string> {
  const product = await database.db.product.findFirstOrThrow({ where: { slug: "iced-caramel-latte" } });
  const quote = await api()
    .post("/v1/cart/quote")
    .send({ lines: [{ productId: product.id, optionIds, qty }], fulfilment: { type: "PICKUP" } })
    .expect(200);
  const answer = await api()
    .post("/v1/orders")
    .set("Idempotency-Key", randomUUID())
    .send({
      contact: { name: "Ayesha", phone: "0300-1234567" },
      fulfilment: { type: "PICKUP" },
      lines: [{ productId: product.id, optionIds, qty }],
      paymentMethod: "COD",
      reviewedTotalPaisa: (quote.body as { totalPaisa: number }).totalPaisa,
    })
    .expect(201);
  return (answer.body as { code: string }).code;
}

/** Walks an order through to the customer's hand. */
async function handOver(code: string): Promise<void> {
  const orders = started.app.get(OrdersService);
  await orders.move(code, "PREPARING", "kds.advance");
  await orders.move(code, "READY", "kds.advance");
  await orders.move(code, "PICKED_UP", "kds.advance");
}

/** The version of an order, for the If-Match every staff action needs. */
async function versionOf(code: string): Promise<string> {
  const order = await database.db.order.findFirstOrThrow({ where: { code }, select: { version: true } });
  return String(order.version);
}

/* ------------------------------------------------------------- the tests */

describe("who may move stock", () => {
  test("a stranger may not look at the store room", async () => {
    await api().get("/v1/admin/inventory/stock").expect(401);
  });

  test("the kitchen may look, and may write off waste", async () => {
    const { milk } = await kitchen();
    await read("/v1/admin/inventory/stock", "kitchen").expect(200);
    await send("post", "/v1/admin/inventory/wastage", "kitchen").send({ materialId: milk.id, unit: "ml", amount: 50, note: "Spilled" }).expect(201);
  });

  test("the kitchen may not restock or correct a count", async () => {
    const { milk } = await kitchen();
    await send("post", "/v1/admin/inventory/restock", "kitchen").send({ materialId: milk.id, unit: "ml", amount: 1_000 }).expect(403);
    await send("post", "/v1/admin/inventory/correction", "kitchen").send({ materialId: milk.id, unit: "ml", amount: 10, note: "Counted" }).expect(403);
  });

  test("a cashier may look, but may not restock", async () => {
    const { milk } = await kitchen();
    await read("/v1/admin/inventory/stock", "cashier").expect(200);
    await send("post", "/v1/admin/inventory/restock", "cashier").send({ materialId: milk.id, unit: "ml", amount: 100 }).expect(403);
  });
});

describe("what an order takes off the shelf", () => {
  test("an almond-milk double-shot latte takes the recipe plus what the add-ons change", async () => {
    const { beans, milk, oat, lid, almond, double } = await kitchen();
    const code = await placeLatte([almond, double]);
    await handOver(code);
    await settle();

    // 18 g of beans and another 18 for the second shot; the almond choice swaps
    // the 180 ml of regular milk for oat; one lid either way.
    expect(await onHandOf(beans.id)).toBe(10_000 - 36);
    expect(await onHandOf(oat.id)).toBe(10_000 - 180);
    expect(await onHandOf(lid.id)).toBe(199);
    // The regular milk is cancelled out exactly, so it is never touched.
    expect(await onHandOf(milk.id)).toBe(10_000);
    expect(await salesOf(milk.id)).toHaveLength(0);
  });

  test("times the quantity, and writes what it cost at the time", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain, 3);
    await handOver(code);
    await settle();

    const [row] = await salesOf(beans.id);
    expect(Number(row?.amount.toString())).toBe(-54);
    expect(Number(row?.unitCostPaisa)).toBe(9);
    expect(row?.move).toBe("SALE");
  });

  test("waits for the hand-over by default", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain);
    const orders = started.app.get(OrdersService);
    await orders.move(code, "PREPARING", "kds.advance");
    await settle();
    expect(await onHandOf(beans.id)).toBe(10_000);

    await orders.move(code, "READY", "kds.advance");
    await orders.move(code, "PICKED_UP", "kds.advance");
    await settle();
    expect(await onHandOf(beans.id)).toBe(10_000 - 18);
  });

  test("goes as soon as the barista starts, when the shop asks for that", async () => {
    const { beans, plain } = await kitchen();
    await send("put", "/v1/admin/inventory/settings").send({ deductionTrigger: "ON_PREPARING", stockReservePercent: 10 }).expect(200);
    const code = await placeLatte(plain);
    await started.app.get(OrdersService).move(code, "PREPARING", "kds.advance");
    await settle();
    expect(await onHandOf(beans.id)).toBe(10_000 - 18);
  });

  test("keeps the rule the order was placed under, even after the setting changes", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain);
    // Placed under "when it is finished"; the shop changes its mind afterwards.
    await send("put", "/v1/admin/inventory/settings").send({ deductionTrigger: "ON_PREPARING", stockReservePercent: 10 }).expect(200);
    await started.app.get(OrdersService).move(code, "PREPARING", "kds.advance");
    await settle();
    expect(await onHandOf(beans.id)).toBe(10_000);
  });

  test("a later recipe edit never changes what an old order took", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain);
    const product = await database.db.product.findFirstOrThrow({ where: { slug: "iced-caramel-latte" } });
    await database.db.recipeItem.update({
      where: { productId_materialId: { productId: product.id, materialId: beans.id } },
      data: { amount: "99" },
    });
    await handOver(code);
    await settle();
    expect(await onHandOf(beans.id)).toBe(10_000 - 18);
  });

  test("a drink with no recipe takes nothing, and does not hold up the rest", async () => {
    await kitchen();
    const brew = await database.db.product.findFirstOrThrow({ where: { slug: "18-hour-cold-brew" } });
    const quote = await api()
      .post("/v1/cart/quote")
      .send({ lines: [{ productId: brew.id, optionIds: [], qty: 1 }], fulfilment: { type: "PICKUP" } })
      .expect(200);
    const placed = await api()
      .post("/v1/orders")
      .set("Idempotency-Key", randomUUID())
      .send({
        contact: { name: "Ayesha", phone: "0300-1234567" },
        fulfilment: { type: "PICKUP" },
        lines: [{ productId: brew.id, optionIds: [], qty: 1 }],
        paymentMethod: "COD",
        reviewedTotalPaisa: (quote.body as { totalPaisa: number }).totalPaisa,
      })
      .expect(201);
    await handOver((placed.body as { code: string }).code);
    await settle();
    expect(await countOf("SALE")).toBe(0);
    const task = await database.db.stockTask.findFirstOrThrow();
    expect(task.doneAt).not.toBeNull();
  });
});

describe("running the job again", () => {
  test("three goes write one set of movements", async () => {
    const { beans, milk, lid, plain } = await kitchen();
    const code = await placeLatte(plain);
    await handOver(code);
    const order = await database.db.order.findFirstOrThrow({ where: { code } });

    await deduction().run(order.id, "DEDUCT");
    await deduction().run(order.id, "DEDUCT");
    await deduction().run(order.id, "DEDUCT");
    await settle();

    expect(await countOf("SALE")).toBe(3);
    expect(await onHandOf(beans.id)).toBe(10_000 - 18);
    expect(await onHandOf(milk.id)).toBe(10_000 - 180);
    expect(await onHandOf(lid.id)).toBe(199);
  });

  test("two goes at the very same moment still write one set", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain);
    await handOver(code);
    const order = await database.db.order.findFirstOrThrow({ where: { code } });

    await Promise.allSettled([deduction().run(order.id, "DEDUCT"), deduction().run(order.id, "DEDUCT")]);
    expect(await database.db.stockMovement.count({ where: { materialId: beans.id, move: "SALE" } })).toBe(1);
    expect(await onHandOf(beans.id)).toBe(10_000 - 18);
  });
});

describe("a hundred orders at once", () => {
  test("leave the amount on hand exactly right", async () => {
    const { beans, milk, lid } = await kitchen();
    const product = await database.db.product.findFirstOrThrow({ where: { slug: "iced-caramel-latte" } });
    const branch = await branchId();
    const customer = await database.db.customer.create({ data: { branchId: branch, phoneE164: "+923001234567", name: "Ayesha" } });
    const needs = [
      { materialId: beans.id, name: "House beans", unit: "g", perOne: 18, amount: 18, costPerUnitPaisa: 9, costPaisa: 162 },
      { materialId: milk.id, name: "Regular milk", unit: "ml", perOne: 180, amount: 180, costPerUnitPaisa: 2, costPaisa: 360 },
      { materialId: lid.id, name: "Cup lids", unit: "pcs", perOne: 1, amount: 1, costPerUnitPaisa: 1_200, costPaisa: 1_200 },
    ];

    const orders = await Promise.all(
      Array.from({ length: 100 }, (_unused, index) =>
        database.db.order.create({
          data: {
            branchId: branch,
            customerId: customer.id,
            code: `SC-X${String(index).padStart(5, "0")}`,
            type: "PICKUP",
            status: "PICKED_UP",
            paymentStatus: "COLLECTED",
            paymentMethod: "COD",
            subtotalPaisa: 1n,
            totalPaisa: 1n,
            deductionTrigger: "ON_COMPLETED",
            placedAt: now,
            items: {
              create: [
                {
                  productId: product.id,
                  nameSnapshot: "Iced Caramel Latte",
                  unitPricePaisa: 1n,
                  qty: 1,
                  lineTotalPaisa: 1n,
                  optionsSnapshot: [],
                  materialsSnapshot: needs,
                },
              ],
            },
          },
          select: { id: true },
        }),
      ),
    );

    // On the same three materials, the way a lunchtime rush arrives. Eight land at
    // the very same moment, which is more than the database pool holds, so the
    // locking is under real contention; the queue itself works through them in
    // order, so this is already harsher than a running shop.
    for (let from = 0; from < orders.length; from += 8) {
      await Promise.all(orders.slice(from, from + 8).map((order) => deduction().run(order.id, "DEDUCT")));
    }

    expect(await onHandOf(beans.id)).toBe(10_000 - 100 * 18);
    expect(await onHandOf(milk.id)).toBe(10_000 - 100 * 180);
    expect(await onHandOf(lid.id)).toBe(200 - 100);
    expect(await countOf("SALE")).toBe(300);

    const check = await read("/v1/admin/inventory/reconcile").expect(200);
    expect((check.body as Reconcile).allAgree).toBe(true);
  }, 120_000);
});

describe("cancelling and refunding", () => {
  test("a cancelled order puts the stock back", async () => {
    const { beans, milk, plain } = await kitchen();
    const code = await placeLatte(plain);
    await handOver(code);
    await settle();
    expect(await onHandOf(beans.id)).toBe(10_000 - 18);

    await send("post", `/v1/admin/orders/${code}/cash-collected`).set("If-Match", await versionOf(code)).send({}).expect(200);
    await send("post", `/v1/admin/orders/${code}/refund`).set("If-Match", await versionOf(code)).send({ reason: "The customer changed their mind" }).expect(200);
    await settle();

    expect(await onHandOf(beans.id)).toBe(10_000);
    expect(await onHandOf(milk.id)).toBe(10_000);
    const rows = await salesOf(beans.id);
    expect(rows.map((row) => row.move)).toEqual(["SALE", "SALE_REVERSAL"]);
  });

  test("the sale is only ever undone once", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain);
    await handOver(code);
    await settle();
    await send("post", `/v1/admin/orders/${code}/cash-collected`).set("If-Match", await versionOf(code)).send({}).expect(200);
    await send("post", `/v1/admin/orders/${code}/refund`).set("If-Match", await versionOf(code)).send({ reason: "Wrong drink" }).expect(200);
    const order = await database.db.order.findFirstOrThrow({ where: { code } });
    await deduction().run(order.id, "REVERSE");
    await deduction().run(order.id, "REVERSE");
    await settle();

    expect(await database.db.stockMovement.count({ where: { materialId: beans.id, move: "SALE_REVERSAL" } })).toBe(1);
    expect(await onHandOf(beans.id)).toBe(10_000);
  });

  test("an order cancelled before it was made takes nothing and puts nothing back", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain);
    await send("post", `/v1/admin/orders/${code}/cancel`).set("If-Match", await versionOf(code)).send({ reason: "Out of beans" }).expect(200);
    await settle();
    expect(await countOf("SALE")).toBe(0);
    expect(await onHandOf(beans.id)).toBe(10_000);
  });
});

describe("the low-stock warning", () => {
  test("goes up once, however many orders follow", async () => {
    const { lid, plain } = await kitchen();
    // 200 lids, warning at 20. Each latte uses one.
    await database.db.rawMaterial.update({ where: { id: lid.id }, data: { onHand: "22" } });

    for (let round = 0; round < 4; round += 1) {
      const code = await placeLatte(plain);
      await handOver(code);
      await settle();
    }

    expect(await onHandOf(lid.id)).toBe(18);
    const alerts = await database.db.stockAlert.findMany({ where: { materialId: lid.id } });
    expect(alerts).toHaveLength(1);
    expect(only(alerts, "alert").clearedAt).toBeNull();
  });

  test("clears when the material is restocked, and may go up again later", async () => {
    const { lid, plain } = await kitchen();
    await database.db.rawMaterial.update({ where: { id: lid.id }, data: { onHand: "21" } });
    const code = await placeLatte(plain);
    await handOver(code);
    await settle();
    expect(await database.db.stockAlert.count({ where: { materialId: lid.id, clearedAt: null } })).toBe(1);

    const back = await send("post", "/v1/admin/inventory/restock").send({ materialId: lid.id, unit: "pcs", amount: 200 }).expect(201);
    expect((back.body as StockMoveResult).alert).toBe("CLEARED");
    expect(await database.db.stockAlert.count({ where: { materialId: lid.id, clearedAt: null } })).toBe(0);

    await database.db.rawMaterial.update({ where: { id: lid.id }, data: { onHand: "21" } });
    const again = await placeLatte(plain);
    await handOver(again);
    await settle();
    expect(await database.db.stockAlert.count({ where: { materialId: lid.id } })).toBe(2);
  });

  test("shows up on the stock screen", async () => {
    const { lid } = await kitchen();
    await send("post", "/v1/admin/inventory/correction").send({ materialId: lid.id, unit: "pcs", amount: -195, note: "Counted" }).expect(201);
    const answer = await read("/v1/admin/inventory/stock").expect(200);
    const list = answer.body as StockList;
    expect(list.lowCount).toBe(1);
    const row = list.rows.find((entry) => entry.materialId === lid.id);
    expect(row?.onHand).toBe(5);
    expect(row?.alertSince).not.toBeNull();
  });
});

describe("moving stock by hand", () => {
  test("a restock adds to the shelf and leaves a draft expense", async () => {
    const { beans } = await kitchen();
    const answer = await send("post", "/v1/admin/inventory/restock")
      .send({ materialId: beans.id, unit: "g", amount: 5_000, unitCostPaisa: 11, vendor: "Habib Traders", note: "Two sacks" })
      .expect(201);
    const result = answer.body as StockMoveResult;
    expect(result.onHand).toBe(15_000);
    expect(result.expenseId).not.toBeNull();

    const expense = await database.db.expense.findFirstOrThrow();
    expect(expense.category).toBe("INVENTORY");
    expect(expense.status).toBe("DRAFT");
    // 5 000 g at 11 paisa, which is the price of this delivery, not the usual one.
    expect(Number(expense.amountPaisa)).toBe(55_000);
    expect(expense.vendor).toBe("Habib Traders");
  });

  test("waste comes off, whichever way round the amount is sent", async () => {
    const { milk } = await kitchen();
    const answer = await send("post", "/v1/admin/inventory/wastage").send({ materialId: milk.id, unit: "ml", amount: 250, note: "Burnt" }).expect(201);
    expect((answer.body as StockMoveResult).onHand).toBe(9_750);
  });

  test("a correction may go either way, but never by nothing", async () => {
    const { milk } = await kitchen();
    await send("post", "/v1/admin/inventory/correction").send({ materialId: milk.id, unit: "ml", amount: -40, note: "Counted" }).expect(201);
    expect(await onHandOf(milk.id)).toBe(9_960);
    await send("post", "/v1/admin/inventory/correction").send({ materialId: milk.id, unit: "ml", amount: 0, note: "Nothing" }).expect(422);
  });

  test("refuses an amount in the wrong unit", async () => {
    const { milk } = await kitchen();
    const answer = await send("post", "/v1/admin/inventory/restock").send({ materialId: milk.id, unit: "g", amount: 100 }).expect(400);
    expect(answer.body).toMatchObject({ code: "WRONG_UNIT", expected: "ml", received: "g" });
    expect(await onHandOf(milk.id)).toBe(10_000);
  });

  test("refuses half a cup lid", async () => {
    const { lid } = await kitchen();
    await send("post", "/v1/admin/inventory/restock").send({ materialId: lid.id, unit: "pcs", amount: 2.5 }).expect(422);
  });

  test("refuses a material that has been put away", async () => {
    const { milk } = await kitchen();
    await database.db.rawMaterial.update({ where: { id: milk.id }, data: { isArchived: true } });
    const answer = await send("post", "/v1/admin/inventory/wastage").send({ materialId: milk.id, unit: "ml", amount: 10, note: "Old" }).expect(409);
    expect(answer.body).toMatchObject({ code: "MATERIAL_ARCHIVED" });
  });

  test("refuses a material that is not there", async () => {
    await kitchen();
    await send("post", "/v1/admin/inventory/wastage").send({ materialId: randomUUID(), unit: "ml", amount: 10, note: "Old" }).expect(422);
  });
});

describe("the ledger", () => {
  test("adds up to the amount on hand for every material", async () => {
    const { beans, milk, plain } = await kitchen();
    const code = await placeLatte(plain, 2);
    await handOver(code);
    await settle();
    await send("post", "/v1/admin/inventory/restock").send({ materialId: beans.id, unit: "g", amount: 1_000 }).expect(201);
    await send("post", "/v1/admin/inventory/wastage").send({ materialId: milk.id, unit: "ml", amount: 300, note: "Spilled" }).expect(201);
    await send("post", "/v1/admin/inventory/correction").send({ materialId: milk.id, unit: "ml", amount: -12.5, note: "Counted" }).expect(201);

    const answer = await read("/v1/admin/inventory/reconcile").expect(200);
    const check = answer.body as Reconcile;
    expect(check.allAgree).toBe(true);
    expect(check.rows.find((row) => row.materialId === milk.id)).toMatchObject({ onHand: 9_327.5, ledger: 9_327.5 });
  });

  test("reads back with the order, the drink and who did it", async () => {
    const { beans, plain } = await kitchen();
    const code = await placeLatte(plain);
    await handOver(code);
    await settle();
    await send("post", "/v1/admin/inventory/restock").send({ materialId: beans.id, unit: "g", amount: 500, note: "A sack" }).expect(201);

    const answer = await read(`/v1/admin/inventory/movements?materialId=${beans.id}`).expect(200);
    const rows = (answer.body as Movements).rows;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ move: "RESTOCK", amount: 500, by: "A manager", note: "A sack", onHandAfter: 10_482 });
    expect(rows[1]).toMatchObject({ move: "SALE", amount: -18, orderCode: code, itemName: "Iced Caramel Latte", by: null });
    expect(rows[2]).toMatchObject({ move: "ADJUSTMENT", note: "Opening count" });
  });

  test("is never edited: the stock screen and the ledger always tell the same story", async () => {
    const { beans } = await kitchen();
    await send("post", "/v1/admin/inventory/correction").send({ materialId: beans.id, unit: "g", amount: -9_999, note: "Counted" }).expect(201);
    // Below the warning level, and the figure is exactly what the ledger says.
    const check = await read("/v1/admin/inventory/reconcile").expect(200);
    expect((check.body as Reconcile).allAgree).toBe(true);
    expect(await onHandOf(beans.id)).toBe(1);
  });
});

describe("a drink that sells itself out", () => {
  test("leaves the menu when a material it needs runs down, and comes back on a restock", async () => {
    const { lid } = await kitchen();
    const onMenu = async () => {
      const answer = await api().get("/v1/menu").expect(200);
      const products = (answer.body as { categories: { products: { slug: string; soldOut: boolean }[] }[] }).categories.flatMap((group) => group.products);
      return products.find((product) => product.slug === "iced-caramel-latte")?.soldOut;
    };
    expect(await onMenu()).toBe(false);

    // One lid left, and the shop keeps a tenth back on top of each serving.
    await database.db.rawMaterial.update({ where: { id: lid.id }, data: { onHand: "1" } });
    expect(await onMenu()).toBe(true);

    await send("post", "/v1/admin/inventory/restock").send({ materialId: lid.id, unit: "pcs", amount: 50 }).expect(201);
    expect(await onMenu()).toBe(false);
  });

  test("a drink with no recipe is never sold out by itself", async () => {
    await kitchen();
    await database.db.rawMaterial.updateMany({ data: { onHand: "0" } });
    const answer = await api().get("/v1/menu").expect(200);
    const products = (answer.body as { categories: { products: { slug: string; soldOut: boolean }[] }[] }).categories.flatMap((group) => group.products);
    expect(products.find((product) => product.slug === "18-hour-cold-brew")?.soldOut).toBe(false);
    expect(products.find((product) => product.slug === "iced-caramel-latte")?.soldOut).toBe(true);
  });

  test("stock running out never blocks the kitchen", async () => {
    const { beans, plain } = await kitchen();
    await database.db.rawMaterial.update({ where: { id: beans.id }, data: { onHand: "5" } });
    const code = await placeLatte(plain);
    await handOver(code);
    await settle();
    // Below zero, and said so plainly, rather than a drink nobody could make.
    expect(await onHandOf(beans.id)).toBe(-13);
  });
});
