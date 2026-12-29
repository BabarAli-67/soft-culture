import { randomUUID } from "node:crypto";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { trackingResponseSchema } from "@sc/shared";
import { io, type Socket } from "socket.io-client";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { MapsProvider } from "../src/modules/delivery/maps.js";
import { OrdersService } from "../src/modules/orders/orders.service.js";
import { TrackingTokens } from "../src/modules/realtime/tracking-token.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/** Tracking an order, live. Needs the PostgreSQL server in infra/docker-compose.yml. */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date;
/** Switched off for everything but the test that measures the limit itself. */
let limiting = false;

/** Counts in memory, so the limit can be tested without a Redis server. */
const counters = new Map<string, number>();
const storage: ThrottlerStorage = {
  increment: (key, ttl, limit, _block, name) => {
    if (!limiting) return Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 });
    const hits = (counters.get(`${name}:${key}`) ?? 0) + 1;
    counters.set(`${name}:${key}`, hits);
    const seconds = Math.ceil(ttl / 1_000);
    return Promise.resolve({ totalHits: hits, timeToExpire: seconds, isBlocked: hits > limit, timeToBlockExpire: hits > limit ? seconds : 0 });
  },
};

/** Wednesday noon in Karachi. The seeded hours are 7:00 to 19:00. */
const NOON = new Date("2026-12-23T07:00:00Z");
const PHONE = "+923001234567";

const sockets = new Set<Socket>();

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    // A real port: the live connection needs one.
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
}, 60_000);

afterAll(async () => {
  await started.app.close();
  await database.drop();
});

beforeEach(async () => {
  now = NOON;
  limiting = false;
  counters.clear();
  await database.db.$executeRaw`TRUNCATE branches, idempotency_keys CASCADE`;
  await seedCatalogue(database.db);
  await database.db.shopSettings.updateMany({ data: { codCapPaisa: 10_000_000n, prepTargetMinutes: 12 } });
});

afterEach(() => {
  for (const socket of sockets) socket.close();
  sockets.clear();
});

const api = () => request(started.server);
const orders = () => started.app.get(OrdersService);

/** Places a cash order for pickup, which is PLACED at once. */
async function place(type: "PICKUP" | "DELIVERY" = "PICKUP"): Promise<string> {
  const { id, basePricePaisa } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
  if (type === "DELIVERY") await database.db.branch.updateMany({ data: { lat: 31.52, lng: 74.35 } });
  const answer = await api()
    .post("/v1/orders")
    .set("Idempotency-Key", randomUUID())
    .send({
      contact: { name: "Ayesha", phone: PHONE },
      fulfilment: type === "PICKUP" ? { type: "PICKUP" } : { type: "DELIVERY", address: "12 Main Boulevard, Gulberg", lat: 31.55, lng: 74.33 },
      lines: [{ productId: id, optionIds: [], qty: 2 }],
      paymentMethod: "COD",
      reviewedTotalPaisa: Number(basePricePaisa) * 2,
    })
    .expect(201);
  return answer.body.code as string;
}

const track = (code: string, phone = PHONE) => api().get(`/v1/orders/${code}/track`).query({ phone });

/** Opens the live connection the way the website does, and waits for it to be let in. */
async function watch(token: string): Promise<{ socket: Socket; next: (event: string, within?: number) => Promise<unknown> }> {
  const socket = io(`${started.url}/customer`, { auth: { token }, transports: ["websocket"], reconnection: false });
  sockets.add(socket);
  const next = (event: string, within = 2_000) =>
    new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No "${event}" within ${within}ms`)), within);
      socket.once(event, (payload: unknown) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  const ready = next("ready", 5_000);
  await ready;
  return { socket, next };
}

describe("asking where an order has got to", () => {
  test("gives the steps so far, the wait and a pass for the live updates", async () => {
    const code = await place();
    const answer = await track(code).expect(200);
    const tracked = trackingResponseSchema.parse(answer.body);

    expect(tracked.code).toBe(code);
    expect(tracked.status).toBe("PLACED");
    expect(tracked.timeline).toEqual([{ status: "PLACED", at: NOON.toISOString() }]);
    expect(tracked.etaMinutes).toBe(12);
    expect(tracked.items[0]?.name).toBeTruthy();
    expect(started.app.get(TrackingTokens).read(tracked.trackingToken)).toBe(code);
    expect(answer.headers["cache-control"]).toBe("no-store");
  });

  test("keeps every step in order, and stops counting down once it has ended", async () => {
    const code = await place();
    await orders().move(code, "PREPARING", "kds.advance");
    await orders().move(code, "READY", "kds.advance");
    await orders().move(code, "PICKED_UP", "kds.advance");

    const tracked = trackingResponseSchema.parse((await track(code).expect(200)).body);
    expect(tracked.timeline.map((step) => step.status)).toEqual(["PLACED", "PREPARING", "READY", "PICKED_UP"]);
    expect(tracked.etaMinutes).toBeUndefined();
  });

  test("shows a cancelled order as cancelled, and asks nobody to wait", async () => {
    const code = await place();
    await orders().move(code, "CANCELLED", "orders.cancel");
    const tracked = trackingResponseSchema.parse((await track(code).expect(200)).body);
    expect(tracked.status).toBe("CANCELLED");
    expect(tracked.timeline.at(-1)?.status).toBe("CANCELLED");
    expect(tracked.etaMinutes).toBeUndefined();
  });

  test("never says a phone number out loud, in the answer or in the logs", async () => {
    const code = await place();
    const answer = await track(code).expect(200);
    expect(JSON.stringify(answer.body)).not.toContain("3001234567");
    expect(started.logs.text).not.toContain("3001234567");
    expect(started.logs.text).not.toContain(`phone=${PHONE}`);
  });
});

describe("AC-3.7-2 guessing at other people's orders", () => {
  test("ten wrong phone numbers are refused, then rate limited", async () => {
    const code = await place();
    limiting = true;
    const tries = [];
    for (let attempt = 0; attempt < 10; attempt++) tries.push(await track(code, "+923009999999"));
    expect(tries.map(({ status }) => status)).toEqual([404, 404, 404, 404, 404, 429, 429, 429, 429, 429]);
    // The limit is on the route, so the right number is refused too until the minute is out.
    expect((await track(code)).status).toBe(429);
  });

  test("a wrong phone number cannot be told apart from an order that does not exist", async () => {
    const code = await place();
    // Everything but the path it was asked at and the id of that one request.
    const strip = (body: Record<string, unknown>) => ({ ...body, instance: "", requestId: "" });

    const wrongPhone = await track(code, "+923009999999");
    const noSuchOrder = await track("SC-ZZZZZZ");
    expect(wrongPhone.status).toBe(404);
    expect(strip(wrongPhone.body)).toEqual(strip(noSuchOrder.body));

    // And takes about as long: a slower "no" would say which of the two it was.
    const time = async (make: () => Promise<unknown>) => {
      const runs = [];
      for (let run = 0; run < 7; run++) {
        const started = performance.now();
        await make();
        runs.push(performance.now() - started);
      }
      return runs.sort((a, b) => a - b)[3] ?? 0;
    };
    const wrong = await time(() => track(code, "+923009999999"));
    const missing = await time(() => track("SC-ZZZZZZ"));
    expect(Math.abs(wrong - missing)).toBeLessThan(Math.max(wrong, missing) * 0.5 + 15);
  });
});

describe("AC-3.7-1 the live connection", () => {
  test("tells an open page about a status change in under two seconds", async () => {
    const code = await place();
    const { trackingToken } = trackingResponseSchema.parse((await track(code).expect(200)).body);
    const { next } = await watch(trackingToken);

    const update = next("order:update", 2_000);
    now = new Date(NOON.getTime() + 60_000);
    await orders().move(code, "PREPARING", "kds.advance");
    expect(await update).toEqual({ code, status: "PREPARING", at: now.toISOString() });

    // The page then asks for the whole state, which is where the truth lives.
    expect(trackingResponseSchema.parse((await track(code)).body).status).toBe("PREPARING");
  });

  test("sends nothing about anybody else's order", async () => {
    const mine = await place();
    const theirs = await place();
    const { trackingToken } = trackingResponseSchema.parse((await track(mine).expect(200)).body);
    const { next } = await watch(trackingToken);

    const update = next("order:update", 800);
    await orders().move(theirs, "PREPARING", "kds.advance");
    await expect(update).rejects.toThrow("No \"order:update\"");
  });

  test("AC-3.7-3 a page that was away comes back to the right state", async () => {
    const code = await place();
    const first = trackingResponseSchema.parse((await track(code).expect(200)).body);
    const { socket } = await watch(first.trackingToken);

    // Away. Two changes happen that this page never hears about.
    socket.close();
    await orders().move(code, "PREPARING", "kds.advance");
    await orders().move(code, "READY", "kds.advance");

    // Back: the same pass still works, and the whole state is asked for again.
    const again = await watch(first.trackingToken);
    expect(again.socket.connected).toBe(true);
    const second = trackingResponseSchema.parse((await track(code).expect(200)).body);
    expect(second.status).toBe("READY");
    expect(second.timeline.map((step) => step.status)).toEqual(["PLACED", "PREPARING", "READY"]);
  });

  test("turns away anyone without a good pass, and says why", async () => {
    const code = await place();
    const tokens = started.app.get(TrackingTokens);
    const stale = tokens.issue(code, new Date(NOON.getTime() - 60 * 60_000)).token;

    for (const token of [stale, "made.up.token", "", undefined]) {
      const socket = io(`${started.url}/customer`, { auth: { token }, transports: ["websocket"], reconnection: false });
      sockets.add(socket);
      const refused = await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("No answer")), 5_000);
        socket.once("refused", (payload: unknown) => {
          clearTimeout(timer);
          resolve(payload);
        });
      });
      expect(refused).toEqual({ reason: "NO_PASS" });
      socket.close();
    }
  });

  test("keeps the staff room shut to anyone who is not signed in as staff", async () => {
    const socket = io(`${started.url}/staff`, { transports: ["websocket"], reconnection: false });
    sockets.add(socket);
    const refused = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No answer")), 5_000);
      socket.once("refused", (payload: unknown) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
    // Who is let in, and what they then hear, is in admin-orders.e2e.test.ts.
    expect(refused).toEqual({ reason: "NOT_SIGNED_IN" });
  });

  test("tells every tab open on the same order", async () => {
    const code = await place();
    const { trackingToken } = trackingResponseSchema.parse((await track(code).expect(200)).body);
    const [one, two] = [await watch(trackingToken), await watch(trackingToken)];

    const updates = Promise.all([one.next("order:update", 2_000), two.next("order:update", 2_000)]);
    await orders().move(code, "PREPARING", "kds.advance");
    const [first, second] = await updates;
    expect(first).toEqual(second);
  });
});
