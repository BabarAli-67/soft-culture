import { Body, Controller, Get, HttpCode, Logger, Module, NotFoundException, Post, Query } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { normalizePhone, orderCreateRequestSchema, type OrderCreateRequest, trackingRequestSchema } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { PrismaService } from "../src/database/prisma.service.js";
import { REDIS } from "../src/redis/redis.module.js";
import { type LogCapture, offlineRedis, startApp } from "./support.js";

/** The parts every route shares, tested without a database or Redis. */

@Controller("test")
class TestController {
  private readonly logger = new Logger("Test");

  @Post("orders")
  @HttpCode(200)
  order(@Body({ schema: orderCreateRequestSchema }) order: OrderCreateRequest) {
    this.logger.log({ order, contact: order.contact }, `Order for ${order.contact.phone}`);
    return order.contact;
  }

  @Get("track")
  track(@Query({ schema: trackingRequestSchema }) query: unknown) {
    return query;
  }

  @Get("rule")
  rule() {
    return normalizePhone("12345");
  }

  @Get("missing")
  missing() {
    throw new NotFoundException("No order with that code");
  }

  @Get("crash")
  crash() {
    throw new Error("Key (phone)=(+923001234567) already exists, password=hunter2");
  }
}

@Module({ controllers: [TestController] })
class TestModule {}

const order = {
  contact: { name: "Ayesha", phone: "0300-1234567" },
  fulfilment: { type: "DELIVERY", address: "12 Main Boulevard, Gulberg", lat: 31.52, lng: 74.35 },
  lines: [{ productId: "01890a5d-ac96-774b-bcce-000000000001", optionIds: [], qty: 1 }],
  paymentMethod: "COD",
  reviewedTotalPaisa: 65_000,
};

const withoutServices = (builder: Parameters<NonNullable<Parameters<typeof startApp>[0]>["override"] & object>[0]) =>
  builder.overrideProvider(PrismaService).useValue({}).overrideProvider(REDIS).useValue(offlineRedis);

let app: NestExpressApplication;
let logs: LogCapture;
let api: ReturnType<typeof request>;

beforeAll(async () => {
  const started = await startApp({ imports: [TestModule], override: withoutServices });
  ({ app, logs } = started);
  api = request(started.server);
});
afterAll(() => app.close());

describe("problem+json errors", () => {
  const problem = (type: string) => `urn:soft-culture:problem:${type}`;

  test("validation lists every field, with customer-facing messages", async () => {
    const response = await api.post("/v1/test/orders").send({ ...order, contact: { name: "", phone: "12345" } });
    expect(response.status).toBe(422);
    expect(response.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({ type: problem("validation-failed"), status: 422, instance: "/v1/test/orders" });
    expect(response.body.errors.map((error: { path: string }) => error.path)).toEqual(["contact.name", "contact.phone"]);
    expect(response.body.errors[1].message).toContain("Pakistani mobile");
  });

  test("a broken business rule keeps its code", async () => {
    const response = await api.get("/v1/test/rule");
    expect(response.body).toMatchObject({ type: problem("domain-rule"), status: 422, code: "NOT_A_PAKISTANI_MOBILE" });
  });

  test("an HTTP exception keeps its message", async () => {
    const response = await api.get("/v1/test/missing");
    expect(response.body).toMatchObject({ type: problem("not-found"), status: 404, detail: "No order with that code" });
  });

  test("an unknown route is a 404 problem", async () => {
    const response = await api.get("/v1/nowhere");
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ type: problem("not-found"), instance: "/v1/nowhere" });
  });

  test("broken JSON and oversized bodies are the caller's fault, not a crash", async () => {
    const broken = await api.post("/v1/test/orders").set("content-type", "application/json").send("{");
    expect(broken.body).toMatchObject({ type: problem("bad-request"), status: 400 });
    const huge = await api.post("/v1/test/orders").send({ note: "x".repeat(200_000) });
    expect(huge.body).toMatchObject({ type: problem("too-large"), status: 413 });
  });

  test("a crash says nothing about its cause", async () => {
    const response = await api.get("/v1/test/crash");
    expect(response.body).toEqual({
      type: problem("internal"),
      title: "Something went wrong",
      status: 500,
      instance: "/v1/test/crash",
      requestId: response.headers["x-request-id"],
    });
  });
});

describe("AC-1.5-4 logs", () => {
  const lines = () => logs.text.trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);

  test("handlers get the parsed value, and the phone and address never reach the logs", async () => {
    const response = await api.post("/v1/test/orders").set("authorization", "Bearer abc.def.ghi").set("cookie", "session=abcdef").send(order);
    expect(response.body).toEqual({ name: "Ayesha", phone: "+923001234567" });
    await api.get("/v1/test/track").query({ code: "SC-7K2M9X", phone: "0300 1234567" });
    await api.get("/v1/test/crash");

    expect(logs.text).toContain("Order for [phone]");
    expect(logs.text).toContain("Key (phone)=([phone])");
    expect(logs.text).not.toMatch(/300[\s-]?1234567|3001234567/);
    for (const secret of ["Main Boulevard", "abc.def.ghi", "abcdef", "code=SC-7K2M9X"]) expect(logs.text).not.toContain(secret);
  });

  test("every line is JSON, and requests carry their id, path and status", async () => {
    await api.get("/v1/test/missing").set("x-request-id", "storefront-12345");
    const completed = lines().filter((line) => line.res);
    expect(completed.find((line) => (line.req as { id: string }).id === "storefront-12345")).toMatchObject({
      req: { method: "GET", path: "/v1/test/missing" },
      res: { status: 404 },
    });
  });
});

describe("headers", () => {
  test("a request id is kept when it is safe and replaced when it is not", async () => {
    expect((await api.get("/v1/test/missing").set("x-request-id", "storefront-12345")).headers["x-request-id"]).toBe("storefront-12345");
    expect((await api.get("/v1/test/missing").set("x-request-id", 'a"b{}<script>')).headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("helmet is on and the framework is not advertised", async () => {
    const { headers } = await api.get("/v1/test/missing");
    expect(headers).toMatchObject({ "x-content-type-options": "nosniff", "strict-transport-security": expect.any(String) });
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("only listed origins may call from a browser", async () => {
    const preflight = (origin: string) => api.options("/v1/test/orders").set({ origin, "access-control-request-method": "POST" });
    expect((await preflight("https://admin.example.com")).headers["access-control-allow-origin"]).toBe("https://admin.example.com");
    expect((await preflight("https://evil.example")).headers["access-control-allow-origin"]).toBeUndefined();
  });
});

test("with Redis down, requests still work and the skipped limit is logged", async () => {
  expect((await api.get("/v1/test/missing")).status).toBe(404);
  expect(logs.text).toContain("Rate limit skipped: offline");
});

describe("API docs", () => {
  test("are served outside production and list the health check", async () => {
    expect((await api.get("/v1/docs")).status).toBe(200);
    expect((await api.get("/v1/docs-json")).body.paths["/v1/health"].get.responses).toHaveProperty("503");
  });

  test("do not exist in production", async () => {
    const production = await startApp({ env: { NODE_ENV: "production" }, override: withoutServices });
    for (const path of ["/v1/docs", "/v1/docs-json", "/v1/docs-yaml"]) expect((await request(production.server).get(path)).status, path).toBe(404);
    await production.app.close();
  });
});
