import { randomUUID } from "node:crypto";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { adminOrderDetailSchema, adminOrderListResponseSchema, ROLES } from "@sc/shared";
import { io, type Socket } from "socket.io-client";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { MapsProvider } from "../src/modules/delivery/maps.js";
import { OrdersService } from "../src/modules/orders/orders.service.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * The staff orders screen: what each role may do to an order, what
 * happens when two people act at once, and what the action log keeps.
 * Needs the PostgreSQL server in infra/docker-compose.yml.
 */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date;

const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

/** Wednesday noon in Karachi. The seeded hours are 7:00 to 19:00. */
const NOON = new Date("2026-12-23T07:00:00Z");
const PHONE = "+923001234567";
const PASSWORD = "a-long-enough-test-password";

const passes = new Map<string, string>();
const sockets = new Set<Socket>();

const api = () => request(started.server);
const orders = () => started.app.get(OrdersService);
const as = (role: string) => passes.get(role) ?? "";

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    listen: true,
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
  now = NOON;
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
  await database.db.shopSettings.updateMany({ data: { codCapPaisa: 10_000_000n, prepTargetMinutes: 12 } });
});

afterEach(() => {
  for (const socket of sockets) socket.close();
  sockets.clear();
});

/** Places a cash order, which is PLACED at once. */
async function place(type: "PICKUP" | "DELIVERY" = "PICKUP", name = "Ayesha", phone = PHONE): Promise<string> {
  const { id } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
  if (type === "DELIVERY") await database.db.branch.updateMany({ data: { lat: 31.52, lng: 74.35 } });
  const lines = [{ productId: id, optionIds: [], qty: 2 }];
  const fulfilment = type === "PICKUP" ? { type: "PICKUP" } : { type: "DELIVERY", address: "12 Main Boulevard, Gulberg", lat: 31.55, lng: 74.33 };

  // The delivery fee is part of the total, so the total is the server's to work out.
  const quote = await api().post("/v1/cart/quote").send({ lines, fulfilment }).expect(200);
  const answer = await api()
    .post("/v1/orders")
    .set("Idempotency-Key", randomUUID())
    .send({ contact: { name, phone }, fulfilment, lines, paymentMethod: "COD", reviewedTotalPaisa: quote.body.totalPaisa })
    .expect(201);
  return answer.body.code as string;
}

const list = (role: string) => api().get("/v1/admin/orders").set("Authorization", `Bearer ${as(role)}`);
const detail = (role: string, code: string) => api().get(`/v1/admin/orders/${code}`).set("Authorization", `Bearer ${as(role)}`);

/** An action, with the version the screen was showing. */
const act = (role: string, code: string, what: string, version: number | null) => {
  const call = api().post(`/v1/admin/orders/${code}/${what}`).set("Authorization", `Bearer ${as(role)}`);
  return version === null ? call : call.set("If-Match", String(version));
};

async function versionOf(code: string): Promise<number> {
  const answer = await detail("manager", code).expect(200);
  return (answer.body as { version: number }).version;
}

/** Takes a pickup order all the way to PICKED_UP, so it can be refunded. */
async function finish(code: string): Promise<void> {
  await orders().move(code, "PREPARING", "kds.advance");
  await orders().move(code, "READY", "kds.advance");
  await orders().move(code, "PICKED_UP", "kds.advance");
}

describe("the orders table", () => {
  test("pages from the server, newest first, and says how many there are", async () => {
    const codes = [await place(), await place(), await place()];
    const answer = await list("manager").query({ page: 1, pageSize: 2 }).expect(200);
    const page = adminOrderListResponseSchema.parse(answer.body);

    expect(page.total).toBe(3);
    expect(page.totalPages).toBe(2);
    expect(page.rows).toHaveLength(2);
    expect(page.rows[0]?.code).toBe(codes[2]);
    expect(answer.headers["cache-control"]).toBe("no-store");
  });

  test("finds an order by its code, whatever case it is typed in", async () => {
    const code = await place();
    await place();
    const answer = await list("manager").query({ q: code.toLowerCase() }).expect(200);
    expect(answer.body.rows.map((row: { code: string }) => row.code)).toEqual([code]);
  });

  test("finds an order by the customer's name or the end of their number", async () => {
    const mine = await place("PICKUP", "Bilal", "+923009998877");
    await place("PICKUP", "Ayesha", PHONE);

    const byName = await list("manager").query({ q: "bil" }).expect(200);
    expect(byName.body.rows.map((row: { code: string }) => row.code)).toEqual([mine]);

    const byPhone = await list("manager").query({ q: "9998877" }).expect(200);
    expect(byPhone.body.rows.map((row: { code: string }) => row.code)).toEqual([mine]);
  });

  test("filters by status, by how it was paid and by type", async () => {
    const pickup = await place("PICKUP");
    const delivery = await place("DELIVERY");
    await orders().move(pickup, "PREPARING", "kds.advance");

    const preparing = await list("manager").query({ status: "PREPARING" }).expect(200);
    expect(preparing.body.rows.map((row: { code: string }) => row.code)).toEqual([pickup]);

    const deliveries = await list("manager").query({ type: "DELIVERY" }).expect(200);
    expect(deliveries.body.rows.map((row: { code: string }) => row.code)).toEqual([delivery]);

    const cash = await list("manager").query({ paymentStatus: "COD_PENDING" }).expect(200);
    expect(cash.body.total).toBe(2);
    const paid = await list("manager").query({ paymentStatus: "PAID" }).expect(200);
    expect(paid.body.total).toBe(0);
  });

  test("filters by a day, counted where the shop is and not in UTC", async () => {
    const code = await place();
    // Karachi is five hours ahead, so 07:00 UTC is the afternoon of the 23rd there.
    const sameDay = await list("manager").query({ from: "2026-12-23", to: "2026-12-23" }).expect(200);
    expect(sameDay.body.rows.map((row: { code: string }) => row.code)).toEqual([code]);

    const dayBefore = await list("manager").query({ from: "2026-12-22", to: "2026-12-22" }).expect(200);
    expect(dayBefore.body.total).toBe(0);
  });

  test("shows only the last four digits of the number", async () => {
    await place();
    const answer = await list("manager").expect(200);
    expect(answer.body.rows[0].phoneTail).toBe("4567");
    expect(JSON.stringify(answer.body)).not.toContain(PHONE);
  });

  test("is closed to the kitchen, which has no business with orders", async () => {
    await place();
    await list("kitchen").expect(403);
  });
});

describe("one order in full", () => {
  test("gives the lines, the customer, the address and the history", async () => {
    const code = await place("DELIVERY");
    const answer = await detail("manager", code).expect(200);
    const order = adminOrderDetailSchema.parse(answer.body);

    expect(order.code).toBe(code);
    expect(order.phone).toBe(PHONE);
    expect(order.customerName).toBe("Ayesha");
    expect(order.items[0]?.qty).toBe(2);
    expect(order.address?.text).toContain("Main Boulevard");
    expect(order.address?.lat).toBeCloseTo(31.55, 2);
    expect(order.distanceKm).toBe(3.2);
    expect(order.deliveryFeePaisa).toBeGreaterThan(0);
    expect(order.history).toEqual([expect.objectContaining({ from: null, to: "PLACED", by: "system" })]);
    expect(order.payments[0]?.status).toBe("COD_PENDING");
    expect(order.nextStatuses).toEqual(["PREPARING", "CANCELLED"]);
  });

  test("names the member of staff who made each move", async () => {
    const code = await place();
    await act("manager", code, "accept", await versionOf(code)).expect(200);
    const answer = await detail("manager", code).expect(200);
    expect(answer.body.history.at(-1)).toMatchObject({ from: "PLACED", to: "PREPARING", by: "A manager" });
  });
});

describe("moving an order on", () => {
  test("accepting it starts the kitchen", async () => {
    const code = await place();
    const answer = await act("cashier", code, "accept", await versionOf(code)).expect(200);
    expect(answer.body.status).toBe("PREPARING");
    expect(answer.body.version).toBe(2);
  });

  test("refuses an action that does not say which version the screen had", async () => {
    const code = await place();
    const answer = await act("manager", code, "accept", null).expect(428);
    expect(answer.body.code).toBe("VERSION_REQUIRED");
  });

  // AC-4.3-1
  test("two staff on the same order: the second is refused and shown the fresh state", async () => {
    const code = await place();
    const version = await versionOf(code);

    await act("manager", code, "accept", version).expect(200);
    const second = await act("cashier", code, "accept", version).expect(409);

    expect(second.body.code).toBe("ORDER_CHANGED");
    expect(second.body.order.status).toBe("PREPARING");
    expect(second.body.order.version).toBe(version + 1);
  });

  // AC-4.3-2
  test("a move that is not allowed is refused by the server", async () => {
    const code = await place();
    const answer = await act("manager", code, "status", await versionOf(code)).send({ to: "DELIVERED" }).expect(409);
    expect(answer.body.code).toBe("ILLEGAL_MOVE");
    expect((await detail("manager", code).expect(200)).body.status).toBe("PLACED");
  });

  test("a pickup order cannot be sent out for delivery", async () => {
    const code = await place("PICKUP");
    await orders().move(code, "PREPARING", "kds.advance");
    await orders().move(code, "READY", "kds.advance");
    const answer = await act("manager", code, "status", await versionOf(code)).send({ to: "OUT_FOR_DELIVERY" }).expect(409);
    expect(answer.body.code).toBe("ILLEGAL_MOVE");
  });

  test("the right the move itself needs is checked, not only the right to open the screen", async () => {
    const code = await place("DELIVERY");
    await orders().move(code, "PREPARING", "kds.advance");
    await orders().move(code, "READY", "kds.advance");
    await database.db.$executeRaw`UPDATE orders SET "riderName" = 'Imran' WHERE code = ${code}`;
    await orders().move(code, "OUT_FOR_DELIVERY", "delivery.assign");
    // Finishing a delivery needs delivery.complete, which a cashier does hold.
    await act("cashier", code, "status", await versionOf(code)).send({ to: "DELIVERED" }).expect(200);
  });
});

describe("jumping an order to another status", () => {
  test("needs a reason, and keeps it on the history", async () => {
    const code = await place();
    await act("manager", code, "override", await versionOf(code)).send({ to: "READY" }).expect(422);

    const answer = await act("manager", code, "override", await versionOf(code))
      .send({ to: "READY", reason: "Machine broke; this one was made first" })
      .expect(200);
    expect(answer.body.status).toBe("READY");
    expect(answer.body.history.at(-1)).toMatchObject({ from: "PLACED", to: "READY", reason: "Machine broke; this one was made first" });
  });

  test("is closed to a cashier", async () => {
    const code = await place();
    await act("cashier", code, "override", await versionOf(code)).send({ to: "READY", reason: "Because I say so" }).expect(403);
  });

  test("cannot bring back an order that is already settled", async () => {
    const code = await place();
    await act("manager", code, "cancel", await versionOf(code)).send({ reason: "Customer changed their mind" }).expect(200);
    const answer = await act("manager", code, "override", await versionOf(code)).send({ to: "PREPARING", reason: "Changed their mind again" }).expect(409);
    expect(answer.body.code).toBe("ILLEGAL_MOVE");
  });
});

describe("riders", () => {
  test("a ready delivery goes out with the rider's name on it", async () => {
    const code = await place("DELIVERY");
    await orders().move(code, "PREPARING", "kds.advance");
    await orders().move(code, "READY", "kds.advance");

    const answer = await act("cashier", code, "rider", await versionOf(code)).send({ riderName: "Imran" }).expect(200);
    expect(answer.body.riderName).toBe("Imran");
    expect(answer.body.status).toBe("OUT_FOR_DELIVERY");
  });

  test("a pickup order has no rider", async () => {
    const code = await place("PICKUP");
    const answer = await act("manager", code, "rider", await versionOf(code)).send({ riderName: "Imran" }).expect(400);
    expect(answer.body.code).toBe("WRONG_ORDER");
  });
});

describe("money", () => {
  test("a cashier can say the cash is in hand", async () => {
    const code = await place();
    await finish(code);
    const answer = await act("cashier", code, "cash-collected", await versionOf(code)).expect(200);
    expect(answer.body.paymentStatus).toBe("COLLECTED");
    expect(answer.body.payments[0]?.status).toBe("COLLECTED");
  });

  // AC-4.3-3
  test("a cashier cannot refund", async () => {
    const code = await place();
    await finish(code);
    await act("cashier", code, "cash-collected", await versionOf(code)).expect(200);
    await act("cashier", code, "refund", await versionOf(code)).send({ reason: "Customer was unhappy" }).expect(403);
    expect((await detail("manager", code).expect(200)).body.paymentStatus).toBe("COLLECTED");
  });

  test("a manager refunds the order and the payment together", async () => {
    const code = await place();
    await finish(code);
    await act("cashier", code, "cash-collected", await versionOf(code)).expect(200);

    const answer = await act("manager", code, "refund", await versionOf(code)).send({ reason: "Drink was cold on arrival" }).expect(200);
    expect(answer.body.status).toBe("REFUNDED");
    expect(answer.body.paymentStatus).toBe("REFUNDED");
    expect(answer.body.payments[0]?.status).toBe("REFUNDED");
  });

  test("there is nothing to refund on an order nobody has paid for", async () => {
    const code = await place();
    await finish(code);
    const answer = await act("manager", code, "refund", await versionOf(code)).send({ reason: "Customer was unhappy" }).expect(422);
    expect(answer.body.code).toBe("ILLEGAL_TRANSITION");
  });

  test("a delivered order can be refunded but not cancelled", async () => {
    const code = await place();
    await finish(code);
    const answer = await act("manager", code, "cancel", await versionOf(code)).send({ reason: "Customer changed their mind" }).expect(422);
    expect(answer.body.code).toBe("ILLEGAL_TRANSITION");
  });
});

// AC-4.3-4
describe("the action log", () => {
  test("keeps every action, with the order before and after", async () => {
    const code = await place();
    await act("manager", code, "accept", await versionOf(code)).expect(200);
    await act("manager", code, "override", await versionOf(code)).send({ to: "READY", reason: "Ready early today" }).expect(200);
    await act("cashier", code, "receipt", null).expect(200);

    const rows = await database.db.auditLog.findMany({ where: { entity: "order" }, orderBy: { at: "asc" } });
    expect(rows.map((row) => row.action)).toEqual(["order.accepted", "order.status_overridden", "order.receipt_resent"]);

    const accepted = rows[0];
    expect(accepted?.before).toMatchObject({ code, status: "PLACED", version: 1 });
    expect(accepted?.after).toMatchObject({ code, status: "PREPARING", version: 2 });
    expect(accepted?.actorId).toBeTruthy();

    const jumped = rows[1];
    expect(jumped?.before).toMatchObject({ status: "PREPARING" });
    expect(jumped?.after).toMatchObject({ status: "READY", reason: "Ready early today" });
  });

  test("records a refusal as nothing at all: a refused action leaves no trace of having happened", async () => {
    const code = await place();
    await act("cashier", code, "override", await versionOf(code)).send({ to: "READY", reason: "Not allowed to do this" }).expect(403);
    expect(await database.db.auditLog.count({ where: { entity: "order" } })).toBe(0);
  });
});

describe("the staff room", () => {
  const connect = (auth: Record<string, unknown>) => {
    const socket = io(`${started.url}/staff`, { auth, transports: ["websocket"], reconnection: false });
    sockets.add(socket);
    const next = (event: string, within = 5_000) =>
      new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`No "${event}" within ${within}ms`)), within);
        socket.once(event, (payload: unknown) => {
          clearTimeout(timer);
          resolve(payload);
        });
      });
    return { socket, next };
  };

  test("turns away anyone without a pass", async () => {
    const { next } = connect({});
    expect(await next("refused")).toEqual({ reason: "NOT_SIGNED_IN" });
  });

  test("lets signed-in staff in, and tells them when an order moves", async () => {
    const code = await place();
    const { next } = connect({ token: as("kitchen"), branch: "main" });
    expect(await next("ready")).toMatchObject({ branch: "main", role: "kitchen" });

    const update = next("order:update");
    await act("manager", code, "accept", await versionOf(code)).expect(200);
    expect(await update).toMatchObject({ code, status: "PREPARING" });
  });
});
