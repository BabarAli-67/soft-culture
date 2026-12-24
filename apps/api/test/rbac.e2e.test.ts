import { Controller, Get, Module, UseGuards } from "@nestjs/common";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { can, type Permission, PERMISSIONS, permissionsOf, ROLES } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { AuthModule } from "../src/modules/auth/auth.module.js";
import { StaffGuard } from "../src/modules/auth/staff.guard.js";
import { RequirePermission } from "../src/modules/rbac/permission.decorator.js";
import { StaffService } from "../src/modules/rbac/staff.service.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * Every role against every right (AC-4.1-1). The routes are made from the list
 * in @sc/shared, so a right added there and forgotten in the database shows up
 * here as a failure. Needs the PostgreSQL server in infra/docker-compose.yml.
 */

/** One route per right, each guarded by that right and nothing else. */
@Controller()
@UseGuards(StaffGuard)
class ProbeController {}

for (const permission of PERMISSIONS) {
  const key = permission.replace(".", "_");
  const descriptor: PropertyDescriptor = { value: () => ({ ok: true }), writable: true, enumerable: false, configurable: true };
  Object.defineProperty(ProbeController.prototype, key, descriptor);
  Get(`probe/${permission}`)(ProbeController.prototype, key, descriptor);
  RequirePermission(permission)(ProbeController.prototype, key, descriptor);
}

@Module({ imports: [AuthModule], controllers: [ProbeController] })
class ProbeModule {}

/** The limit is not what this file is about. */
const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

const PASSWORD = "a-long-enough-test-password";

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
const passes = new Map<string, string>();

const api = () => request(started.server);

async function signIn(email: string): Promise<string> {
  const answer = await api().post("/v1/admin/auth/login").send({ email, password: PASSWORD }).expect(200);
  return (answer.body as { accessToken: string }).accessToken;
}

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: { DATABASE_URL: database.url },
    imports: [ProbeModule],
    override: (builder) => builder.overrideProvider(REDIS).useValue(offlineRedis).overrideProvider(RedisThrottlerStorage).useValue(storage),
  });
  await seedRbac(database.db);
  for (const role of ROLES) {
    const email = `${role}@example.com`;
    await makeStaff(database.db, { email, name: role, role, password: PASSWORD });
    passes.set(role, await signIn(email));
  }
}, 120_000);

afterAll(async () => {
  await started.app.close();
  await database.drop();
});

describe("the seeded rights", () => {
  test("are exactly the matrix in @sc/shared", async () => {
    for (const role of ROLES) {
      const rows = await database.db.role.findUniqueOrThrow({
        where: { name: role },
        select: { permissions: { select: { permission: { select: { name: true } } } } },
      });
      expect(rows.permissions.map(({ permission }) => permission.name).sort()).toEqual([...permissionsOf(role)].sort());
    }
  });

  test("hold every right the code knows about, and no others", async () => {
    const names = (await database.db.permission.findMany({ select: { name: true } })).map(({ name }) => name).sort();
    expect(names).toEqual([...PERMISSIONS].sort());
  });
});

describe("every role against every right", () => {
  for (const role of ROLES) {
    for (const permission of PERMISSIONS) {
      const allowed = can(role, permission as Permission);
      test(`${role} ${allowed ? "may" : "may not"} ${permission}`, async () => {
        await api()
          .get(`/v1/probe/${permission}`)
          .set("Authorization", `Bearer ${passes.get(role) ?? ""}`)
          .expect(allowed ? 200 : 403);
      });
    }
  }
});

describe("a guarded route", () => {
  test("turns away a caller with no pass at all", async () => {
    const answer = await api().get("/v1/probe/orders.view").expect(401);
    expect((answer.body as { code?: string }).code).toBe("NOT_SIGNED_IN");
  });

  test("turns away a pass that has been tampered with", async () => {
    const pass = passes.get("manager") ?? "";
    await api().get("/v1/probe/orders.view").set("Authorization", `Bearer ${pass}x`).expect(401);
    await api().get("/v1/probe/orders.view").set("Authorization", pass).expect(401);
  });

  test("turns away a browser on another site, cookie or no cookie", async () => {
    const answer = await api()
      .get("/v1/probe/orders.view")
      .set("Authorization", `Bearer ${passes.get("manager") ?? ""}`)
      .set("Origin", "https://not-the-admin-site.example")
      .expect(403);
    expect((answer.body as { code?: string }).code).toBe("WRONG_ORIGIN");
  });

  test("lets the admin site through", async () => {
    await api()
      .get("/v1/probe/orders.view")
      .set("Authorization", `Bearer ${passes.get("manager") ?? ""}`)
      .set("Origin", "https://admin.example.com")
      .expect(200);
  });
});

describe("a pass that is now out of date", () => {
  test("still opens an everyday route, but not a sensitive one, once the person is switched off", async () => {
    const email = "leaver@example.com";
    const { id } = await makeStaff(database.db, { email, name: "Leaver", role: "manager", password: PASSWORD });
    const pass = await signIn(email);
    await api().get("/v1/probe/orders.view").set("Authorization", `Bearer ${pass}`).expect(200);
    await api().get("/v1/probe/orders.refund").set("Authorization", `Bearer ${pass}`).expect(200);

    await started.app.get(StaffService).setActive(null, id, false, null);

    // Money is checked against the database every time, so it stops at once.
    const answer = await api().get("/v1/probe/orders.refund").set("Authorization", `Bearer ${pass}`).expect(401);
    expect((answer.body as { code?: string }).code).toBe("NOT_SIGNED_IN");
  });

  test("loses a sensitive right as soon as the role is changed", async () => {
    const email = "demoted@example.com";
    const { id } = await makeStaff(database.db, { email, name: "Demoted", role: "manager", password: PASSWORD });
    const pass = await signIn(email);
    await api().get("/v1/probe/orders.refund").set("Authorization", `Bearer ${pass}`).expect(200);

    await started.app.get(StaffService).changeRole(null, id, "cashier", null);

    await api().get("/v1/probe/orders.refund").set("Authorization", `Bearer ${pass}`).expect(403);
    // The same pass still names them a manager, which is why sensitive rights are re-read.
    await api().get("/v1/probe/orders.view").set("Authorization", `Bearer ${pass}`).expect(200);
  });
});
