import { Controller, Get, Module } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { startApp, startProxy, variables } from "./support.js";

/** Needs the servers in infra/docker-compose.yml. */

type App = Awaited<ReturnType<typeof startApp>>;
type Proxy = Awaited<ReturnType<typeof startProxy>>;

describe("GET /v1/health", () => {
  let app: App;
  let postgres: Proxy;
  let redis: Proxy;
  const health = () => request(app.server).get("/v1/health");
  const until = (check: () => Promise<void>) => vi.waitFor(check, { timeout: 5_000, interval: 100 });

  beforeAll(async () => {
    postgres = await startProxy(new URL(variables.DATABASE_URL));
    redis = await startProxy(new URL(variables.REDIS_URL));
    app = await startApp({ env: { DATABASE_URL: postgres.url, REDIS_URL: redis.url } });
  });
  afterAll(async () => {
    await app.app.close();
    await Promise.all([postgres.stop(), redis.stop()]);
  });

  test("AC-1.5-1 is 200 when both are up", () =>
    until(async () => {
      const response = await health();
      expect(response.body).toEqual({ status: "ok", db: "up", redis: "up", version: expect.stringMatching(/^\d+\.\d+\.\d+/) });
      expect(response.status).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
    }));

  test("AC-1.5-2 is 503 within 5 s of Redis stopping, and recovers by itself", async () => {
    await redis.stop();
    await until(async () => {
      const response = await health();
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ status: "unavailable", db: "up", redis: "down" });
    });
    await redis.start();
    await until(async () => expect((await health()).status).toBe(200));
  });

  test("is 503 when PostgreSQL stops, and recovers by itself", async () => {
    await postgres.stop();
    await until(async () => expect((await health()).body).toMatchObject({ db: "down", redis: "up" }));
    await postgres.start();
    await until(async () => expect((await health()).status).toBe(200));
  });
});

@Controller("limited")
class LimitedController {
  @Get()
  @Throttle({ default: { ttl: 2_000, limit: 3 } })
  get() {
    return "ok";
  }
}

@Module({ controllers: [LimitedController] })
class LimitedModule {}

test("the rate limit is shared by every instance and ends with its window", async () => {
  const cleaner = new Redis(variables.REDIS_URL);
  for (const key of await cleaner.keys("rate-limit:*")) await cleaner.del(key);
  await cleaner.quit();

  const apps = [await startApp({ imports: [LimitedModule] }), await startApp({ imports: [LimitedModule] })] as const;
  const call = (index: 0 | 1) => request(apps[index].server).get("/v1/limited");
  await vi.waitFor(async () => {
    for (const { server } of apps) expect((await request(server).get("/v1/health")).status).toBe(200);
  });

  const statuses = [];
  for (const index of [0, 1, 0, 1] as const) statuses.push((await call(index)).status);
  expect(statuses).toEqual([200, 200, 200, 429]);

  const blocked = await call(0);
  expect(blocked.body).toMatchObject({ type: "urn:soft-culture:problem:rate-limited", status: 429 });
  expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);

  await vi.waitFor(async () => expect((await call(0)).status).toBe(200), { timeout: 4_000, interval: 250 });
  await Promise.all(apps.map(({ app }) => app.close()));
});
