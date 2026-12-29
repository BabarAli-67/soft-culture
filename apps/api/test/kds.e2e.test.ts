import { randomUUID } from "node:crypto";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { kdsBoardSchema, ROLES, shopStatusResponseSchema } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { MapsProvider } from "../src/modules/delivery/maps.js";
import { OrdersService } from "../src/modules/orders/orders.service.js";
import { BusyService } from "../src/modules/shop/busy.service.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * The kitchen screen: the board, one tap, taking a tap back, and the
 * busy time the website shows. Needs the PostgreSQL server in infra/docker-compose.yml.
 */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date;

const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

/** Wednesday noon in Karachi. The seeded hours are 7:00 to 19:00. */
const NOON = new Date("2026-12-23T07:00:00Z");
const PASSWORD = "a-long-enough-test-password";
const passes = new Map<string, string>();

const api = () => request(started.server);
const orders = () => started.app.get(OrdersService);
const as = (role: string) => passes.get(role) ?? "";

/** The held busy answer would otherwise hide a change made moments ago. */
const forgetBusy = async () => {
  const branch = await database.db.branch.findFirstOrThrow();
  started.app.get(BusyService).forget(branch.id);
};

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
  await database.db.shopSettings.updateMany({ data: { codCapPaisa: 10_000_000n, prepTargetMinutes: 12, activeStations: 1 } });
  await forgetBusy();
});

/** Places a cash order, which is PLACED at once. */
async function place(type: "PICKUP" | "DELIVERY" = "PICKUP", note = "No sugar"): Promise<string> {
  const { id, basePricePaisa } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
  if (type === "DELIVERY") await database.db.branch.updateMany({ data: { lat: 31.52, lng: 74.35 } });
  const lines = [{ productId: id, optionIds: [], qty: 2, note }];
  const fulfilment = type === "PICKUP" ? { type: "PICKUP" } : { type: "DELIVERY", address: "12 Main Boulevard, Gulberg", lat: 31.55, lng: 74.33 };
  // A delivery costs more than the lines do, so the server works the total out.
  const quote = await api().post("/v1/cart/quote").send({ lines, fulfilment }).expect(200);
  void basePricePaisa;
  const answer = await api()
    .post("/v1/orders")
    .set("Idempotency-Key", randomUUID())
    .send({ contact: { name: "Ayesha", phone: "+923001234567" }, fulfilment, lines, paymentMethod: "COD", reviewedTotalPaisa: quote.body.totalPaisa })
    .expect(201);
  return answer.body.code as string;
}

const board = (role = "kitchen") => api().get("/v1/admin/kds/board").set("Authorization", `Bearer ${as(role)}`);
const tap = (code: string, from: string, role = "kitchen") =>
  api().post(`/v1/admin/kds/${code}/advance`).set("Authorization", `Bearer ${as(role)}`).send({ from });
const undo = (code: string, role = "kitchen") => api().post(`/v1/admin/kds/${code}/undo`).set("Authorization", `Bearer ${as(role)}`).send({});

describe("the board", () => {
  test("shows what is still to be made, oldest first, with the add-ons and the notes", async () => {
    const first = await place("PICKUP", "Extra hot");
    now = new Date(NOON.getTime() + 60_000);
    const second = await place("PICKUP");

    const answer = await board().expect(200);
    const seen = kdsBoardSchema.parse(answer.body);

    expect(seen.tickets.map((ticket) => ticket.code)).toEqual([first, second]);
    expect(seen.tickets[0]?.items[0]).toMatchObject({ qty: 2, note: "Extra hot" });
    expect(seen.tickets[0]?.startedAt).toBeNull();
    expect(seen.prepTargetMinutes).toBe(12);
    expect(seen.serverTime).toBe(now.toISOString());
    expect(answer.headers["cache-control"]).toBe("no-store");
  });

  test("leaves out everything the kitchen has finished with", async () => {
    const open = await place();
    const gone = await place();
    await orders().move(gone, "CANCELLED", "orders.cancel");

    const answer = await board().expect(200);
    expect(answer.body.tickets.map((ticket: { code: string }) => ticket.code)).toEqual([open]);
  });

  test("is closed to anyone not signed in", async () => {
    await place();
    await api().get("/v1/admin/kds/board").expect(401);
  });
});

describe("one tap", () => {
  test("takes a ticket across the board and off it", async () => {
    const code = await place("PICKUP");

    const started = await tap(code, "PLACED").expect(200);
    expect(started.body.ticket.status).toBe("PREPARING");
    expect(started.body.ticket.startedAt).toBe(now.toISOString());
    expect(started.body.undoUntil).toBeTruthy();

    const ready = await tap(code, "PREPARING").expect(200);
    expect(ready.body.ticket.status).toBe("READY");

    const handed = await tap(code, "READY").expect(200);
    // Picked up: it has left the kitchen, so there is no ticket to answer with.
    expect(handed.body.ticket).toBeNull();
    expect((await board().expect(200)).body.tickets).toEqual([]);
  });

  test("leaves a ready delivery for the rider instead of taking it off", async () => {
    const code = await place("DELIVERY");
    await tap(code, "PLACED").expect(200);
    await tap(code, "PREPARING").expect(200);

    const answer = await tap(code, "READY").expect(409);
    expect(answer.body.code).toBe("TICKET_MOVED");
    expect((await board().expect(200)).body.tickets[0].status).toBe("READY");
  });

  // Two screens in one kitchen.
  test("a tap from a board that has gone stale is refused, not guessed at", async () => {
    const code = await place();
    await tap(code, "PLACED").expect(200);

    // The second screen still shows it in the first column.
    const answer = await tap(code, "PLACED").expect(409);
    expect(answer.body.code).toBe("TICKET_MOVED");
    expect((await board().expect(200)).body.tickets[0].status).toBe("PREPARING");
  });
});

// AC-4.4-3
describe("taking a tap back", () => {
  test("puts the ticket back and leaves no trace in its history", async () => {
    const code = await place();
    await tap(code, "PLACED").expect(200);
    const order = await database.db.order.findFirstOrThrow({ where: { code }, include: { history: true } });
    expect(order.history.map((row) => row.to)).toEqual(["PLACED", "PREPARING"]);

    now = new Date(NOON.getTime() + 3_000);
    const answer = await undo(code).expect(200);
    expect(answer.body.ticket.status).toBe("PLACED");
    expect(answer.body.ticket.startedAt).toBeNull();

    const after = await database.db.order.findFirstOrThrow({ where: { code }, include: { history: true } });
    expect(after.history.map((row) => row.to)).toEqual(["PLACED"]);
    // The version still moves, so another screen knows something happened.
    expect(after.version).toBe(order.version + 1);
  });

  test("is too late once the few seconds are up", async () => {
    const code = await place();
    await tap(code, "PLACED").expect(200);

    now = new Date(NOON.getTime() + 60_000);
    const answer = await undo(code).expect(409);
    expect(answer.body.code).toBe("NOTHING_TO_UNDO");
    expect((await board().expect(200)).body.tickets[0].status).toBe("PREPARING");
  });

  test("belongs to whoever made the tap", async () => {
    const code = await place();
    await tap(code, "PLACED", "kitchen").expect(200);
    const answer = await undo(code, "cashier").expect(409);
    expect(answer.body.code).toBe("NOTHING_TO_UNDO");
  });

  test("cannot reach past a move that came after it", async () => {
    const code = await place();
    await tap(code, "PLACED").expect(200);
    await tap(code, "PREPARING").expect(200);
    // The first tap is no longer the last thing that happened.
    await undo(code).expect(200);
    const answer = await undo(code).expect(200);
    expect(answer.body.ticket.status).toBe("PLACED");
  });

  test("there is nothing to take back on an order nobody has touched", async () => {
    const code = await place();
    const answer = await undo(code).expect(409);
    expect(answer.body.code).toBe("NOTHING_TO_UNDO");
  });

  test("every tap and every undo is in the action log", async () => {
    const code = await place();
    await tap(code, "PLACED").expect(200);
    now = new Date(NOON.getTime() + 2_000);
    await undo(code).expect(200);

    const rows = await database.db.auditLog.findMany({ where: { entity: "order" }, orderBy: { at: "asc" } });
    expect(rows.map((row) => row.action)).toEqual(["kds.advanced", "kds.undone"]);
    expect(rows[1]?.before).toMatchObject({ status: "PREPARING" });
    expect(rows[1]?.after).toMatchObject({ status: "PLACED" });
  });
});

describe("how busy the website says the kitchen is", () => {
  test("is the shop's own target when nothing is waiting", async () => {
    const answer = await api().get("/v1/shop/status").expect(200);
    expect(shopStatusResponseSchema.parse(answer.body).busyEtaMinutes).toBe(12);
  });

  test("goes up as tickets pile up, using how long drinks have really been taking", async () => {
    // One finished ticket that took six minutes, so the rolling average is six.
    const done = await place();
    await tap(done, "PLACED").expect(200);
    now = new Date(NOON.getTime() + 6 * 60_000);
    await tap(done, "PREPARING").expect(200);
    await tap(done, "READY").expect(200);

    for (let i = 0; i < 4; i += 1) await place();
    await forgetBusy();

    // Four waiting × six minutes ÷ one station = 24.
    const answer = await api().get("/v1/shop/status").expect(200);
    expect(answer.body.busyEtaMinutes).toBe(24);
  });

  test("halves when two people are making drinks", async () => {
    const done = await place();
    await tap(done, "PLACED").expect(200);
    now = new Date(NOON.getTime() + 6 * 60_000);
    await tap(done, "PREPARING").expect(200);
    await tap(done, "READY").expect(200);

    for (let i = 0; i < 4; i += 1) await place();
    await database.db.shopSettings.updateMany({ data: { activeStations: 2 } });
    await forgetBusy();

    expect((await api().get("/v1/shop/status").expect(200)).body.busyEtaMinutes).toBe(12);
  });
});
