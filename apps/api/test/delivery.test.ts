import type { NestExpressApplication } from "@nestjs/platform-express";
import { deliveryQuoteResponseSchema } from "@sc/shared";
import request from "supertest";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Env } from "../src/config/env.js";
import { PrismaService } from "../src/database/prisma.service.js";
import { GoogleMapsProvider } from "../src/modules/delivery/google-maps.provider.js";
import { MapsProvider, MapsUnavailableError } from "../src/modules/delivery/maps.js";
import { REDIS } from "../src/redis/redis.module.js";
import { type LogCapture, offlineRedis, startApp } from "./support.js";

/** POST /v1/delivery/quote from the request to the answer, without a database, Redis or Google. */

const shop = { lat: 31.52, lng: 74.35 };
const customer = { lat: 31.55, lng: 74.33 };
const settings = { deliveryRatePaisa: 5_000n, maxRadiusKm: 10, minDeliveryFeePaisa: null, freeDeliveryOverPaisa: null };

const memoryRedis = () => {
  const held = new Map<string, string>();
  const lifetimes: unknown[] = [];
  return {
    ...offlineRedis,
    held,
    lifetimes,
    get: (key: string) => Promise.resolve(held.get(key) ?? null),
    set: (key: string, value: string, ...lifetime: unknown[]) => {
      held.set(key, value);
      lifetimes.push(lifetime);
      return Promise.resolve("OK");
    },
  };
};

let app: NestExpressApplication | undefined;
/** nestjs-pino keeps the first logger of a process, so every app here writes to the first capture. */
let logs: LogCapture | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(
  options: { km?: number | null | Error; maps?: MapsProvider; branch?: object; redis?: object; env?: Partial<Env> } = {},
) {
  const { km = 4.21 } = options;
  const distanceKm = vi.fn<MapsProvider["distanceKm"]>(() => (km instanceof Error ? Promise.reject(km) : Promise.resolve(km)));
  const branch = { ...shop, settings, ...options.branch };
  const redis = options.redis ?? memoryRedis();
  const started = await startApp({
    env: options.env,
    override: (builder) =>
      builder
        .overrideProvider(PrismaService)
        .useValue({ branch: { findUnique: () => Promise.resolve(branch) } })
        .overrideProvider(REDIS)
        .useValue(redis)
        .overrideProvider(MapsProvider)
        .useValue(options.maps ?? { distanceKm, geocode: () => Promise.resolve(null) }),
  });
  app = started.app;
  logs ??= started.logs;
  const quote = (point: object = customer) => request(started.server).post("/v1/delivery/quote").send(point);
  return { quote, distanceKm };
}

const UNAVAILABLE = { status: 503, detail: "Delivery quote unavailable - choose pickup" };

describe("the quote", () => {
  test("every started kilometre costs the shop's rate", async () => {
    const { quote } = await start({ km: 4.21 });
    const response = await quote();
    expect(response.status).toBe(200);
    expect(deliveryQuoteResponseSchema.parse(response.body)).toEqual(response.body);
    expect(response.body).toEqual({ inRange: true, distanceKm: 4.21, feePaisa: 25_000, maxRadiusKm: 10 });
  });

  test.each([
    [10, { inRange: true, feePaisa: 50_000 }],
    [10.01, { inRange: false, feePaisa: null }],
  ])("AC-3.2-1 the limit is 10 km and the address is %f km away", async (km, expected) => {
    const { quote } = await start({ km });
    expect((await quote()).body).toEqual({ ...expected, distanceKm: km, maxRadiusKm: 10 });
  });

  test("a pin at the shop pays nothing, or the minimum fee when there is one", async () => {
    expect((await (await start({ km: 0 })).quote(shop)).body).toMatchObject({ distanceKm: 0, feePaisa: 0 });
    await app?.close();
    const { quote } = await start({ km: 0, branch: { settings: { ...settings, minDeliveryFeePaisa: 10_000n } } });
    expect((await quote(shop)).body).toMatchObject({ distanceKm: 0, feePaisa: 10_000 });
  });

  test("free delivery over an amount does not make a quote without a cart free", async () => {
    const { quote } = await start({ km: 2, branch: { settings: { ...settings, freeDeliveryOverPaisa: 200_000n } } });
    expect((await quote()).body.feePaisa).toBe(10_000);
  });
});

describe("points we refuse", () => {
  test.each([
    ["London", { lat: 51.5, lng: -0.12 }],
    ["south of Karachi, at sea", { lat: 23.4, lng: 66 }],
    ["0, 0", { lat: 0, lng: 0 }],
  ])("%s is not in Pakistan", async (_place, point) => {
    const { quote, distanceKm } = await start();
    const response = await quote(point);
    expect(response.status).toBe(422);
    expect(response.body.code).toBe("OUTSIDE_PAKISTAN");
    expect(distanceKm).not.toHaveBeenCalled();
  });

  test.each([
    ["Karachi", { lat: 24.86, lng: 67 }],
    ["Gwadar", { lat: 25.12, lng: 62.33 }],
    ["Skardu", { lat: 35.3, lng: 75.63 }],
  ])("%s is", async (_place, point) => expect((await (await start()).quote(point)).status).toBe(200));

  test.each([[{ lat: 91, lng: 74 }], [{ lat: "31.5", lng: 74 }], [{ lat: 31.5 }], [{}]])("not a point: %j", async (point) => {
    const response = await (await start()).quote(point);
    expect(response.status).toBe(422);
    expect(response.body.type).toBe("urn:soft-culture:problem:validation-failed");
  });

  test("a point no road goes to", async () => {
    const response = await (await start({ km: null })).quote();
    expect(response.status).toBe(422);
    expect(response.body.code).toBe("NO_ROUTE");
  });
});

describe("AC-3.2-2 the same point is asked for once", () => {
  test("a second request, and one a few metres away, use the stored answer for 24 hours", async () => {
    const redis = memoryRedis();
    const { quote, distanceKm } = await start({ redis });
    const first = await quote({ lat: 31.55001, lng: 74.33001 });
    const second = await quote({ lat: 31.54999, lng: 74.32999 });
    expect(second.body).toEqual(first.body);
    expect(distanceKm).toHaveBeenCalledTimes(1);
    expect(redis.lifetimes).toEqual([["EX", 86_400]]);
    expect([...redis.held.keys()]).toEqual(["delivery:distance:31.5200,74.3500:31.5500,74.3300"]);
  });

  test("so do requests at the same moment", async () => {
    const { quote, distanceKm } = await start();
    const answers = await Promise.all([quote(), quote(), quote()]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(distanceKm).toHaveBeenCalledTimes(1);
  });

  test("a distance of 0 and 'no road' are remembered too", async () => {
    for (const km of [0, null]) {
      const { quote, distanceKm } = await start({ km });
      await quote();
      await quote();
      expect(distanceKm).toHaveBeenCalledTimes(1);
      await app?.close();
    }
  });

  test("another point is asked for", async () => {
    const { quote, distanceKm } = await start();
    await quote();
    await quote({ ...customer, lat: 31.5501 });
    expect(distanceKm).toHaveBeenCalledTimes(2);
  });

  test("without Redis the quote still works", async () => {
    const { quote } = await start({ redis: offlineRedis });
    expect((await quote()).body.feePaisa).toBe(25_000);
  });
});

describe("AC-3.2-3 when the distance cannot be worked out", () => {
  const slowGoogle = () =>
    new GoogleMapsProvider("server-key", {
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error))),
    });

  test("a slow Google offers pickup, and leaves no key or address in the logs", async () => {
    const { quote } = await start({ maps: slowGoogle() });
    const response = await quote();
    expect(response.body).toMatchObject(UNAVAILABLE);
    expect(logs?.text).toContain("no answer within 20 ms");
    expect(logs?.text).not.toMatch(/server-key|31\.55|74\.33/);
  });

  test("or measures a straight line, if the shop chose that", async () => {
    const { quote } = await start({ maps: slowGoogle(), env: { MAPS_FAILURE_POLICY: "STRAIGHT_LINE" } });
    const { status, body } = await quote();
    expect(status).toBe(200);
    expect(body).toMatchObject({ inRange: true, feePaisa: 20_000 });
    expect(body.distanceKm).toBeCloseTo(3.84, 1);
  });

  test("a failure is not remembered", async () => {
    const redis = memoryRedis();
    const { quote, distanceKm } = await start({ km: new MapsUnavailableError("down"), redis });
    expect((await quote()).status).toBe(503);
    distanceKm.mockResolvedValueOnce(1);
    expect((await quote()).body.feePaisa).toBe(5_000);
  });

  test("a shop with no map position offers pickup, whatever the setting", async () => {
    const { quote, distanceKm } = await start({ branch: { lat: null, lng: null }, env: { MAPS_FAILURE_POLICY: "STRAIGHT_LINE" } });
    expect((await quote()).body).toMatchObject(UNAVAILABLE);
    expect(distanceKm).not.toHaveBeenCalled();
  });
});
