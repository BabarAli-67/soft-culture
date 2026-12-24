import type { ThrottlerStorage } from "@nestjs/throttler";
import { permissionsOf } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac, seedSuperAdmin } from "../src/database/seed-rbac.js";
import { LOCK_MINUTES, MAX_FAILURES } from "../src/modules/auth/auth.service.js";
import { CodeSender } from "../src/modules/payments/code-sender.js";
import { StaffService } from "../src/modules/rbac/staff.service.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/** Staff sign-in (SC-4.1). Needs the PostgreSQL server in infra/docker-compose.yml. */

const MINUTE = 60_000;
const NOON = new Date("2026-12-23T07:00:00Z");
const PASSWORD = "a-long-enough-test-password";
const EMAIL = "manager@example.com";
const PHONE = "+923001234567";

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date;
let logStart = 0;
let userId = "";
const sent: { phone: string; code: string }[] = [];

/** The limit is measured in its own test only. */
let limiting = false;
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
        .overrideProvider(CodeSender)
        .useValue({
          send: (phone: string, code: string) => {
            sent.push({ phone, code });
            return Promise.resolve();
          },
        })
        .overrideProvider(Clock)
        .useValue({ now: () => now }),
  });
}, 120_000);

afterAll(async () => {
  await started.app.close();
  await database.drop();
});

beforeEach(async () => {
  now = NOON;
  limiting = false;
  counters.clear();
  sent.length = 0;
  logStart = started.logs.text.length;
  await database.db.$executeRaw`TRUNCATE branches, staff_users, roles, permissions, phone_codes CASCADE`;
  await seedCatalogue(database.db);
  await seedRbac(database.db);
  ({ id: userId } = await makeStaff(database.db, { email: EMAIL, name: "Mina", role: "manager", password: PASSWORD }));
});

const api = () => request(started.server);
const logs = () => started.logs.text.slice(logStart);
const later = (minutes: number) => (now = new Date(now.getTime() + minutes * MINUTE));

const login = (body: object = { email: EMAIL, password: PASSWORD }) => api().post("/v1/admin/auth/login").send(body);

/** The refresh pass as a browser would send it back. */
const cookieOf = (answer: request.Response): string => {
  const header = answer.headers["set-cookie"];
  const list = Array.isArray(header) ? header : [header];
  const refresh = list.find((line) => typeof line === "string" && line.startsWith("sc_refresh="));
  return refresh ? (refresh.split(";")[0] ?? "") : "";
};

const actions = () => database.db.auditLog.findMany({ orderBy: { at: "asc" }, select: { action: true, actorId: true, before: true, after: true } });

describe("signing in", () => {
  test("gives an access pass, who they are, and a cookie the page cannot read", async () => {
    const answer = await login().expect(200);
    const body = answer.body as { accessToken: string; expiresInSeconds: number; user: { email: string; role: string; permissions: string[] } };
    expect(body.expiresInSeconds).toBe(15 * 60);
    expect(body.user.email).toBe(EMAIL);
    expect(body.user.role).toBe("manager");
    expect(body.user.permissions).toEqual([...permissionsOf("manager")].sort());

    const cookie = (Array.isArray(answer.headers["set-cookie"]) ? answer.headers["set-cookie"] : []).join("; ");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/v1/admin/auth");
    expect(answer.headers["cache-control"]).toBe("no-store");
    // The refresh pass is in the cookie and nowhere else.
    expect(JSON.stringify(body)).not.toContain(cookieOf(answer).split("=")[1] ?? "never");
  });

  test("writes the sign-in to the action log, and records the time", async () => {
    await login().expect(200);
    expect(await actions()).toEqual([{ action: "auth.login", actorId: userId, before: null, after: { role: "manager" } }]);
    const user = await database.db.staffUser.findUniqueOrThrow({ where: { id: userId }, select: { lastLoginAt: true, failedAttempts: true } });
    expect(user.lastLoginAt?.toISOString()).toBe(NOON.toISOString());
    expect(user.failedAttempts).toBe(0);
  });

  test("answers a wrong password, an unknown email and a switched-off account exactly the same way", async () => {
    await makeStaff(database.db, { email: "gone@example.com", name: "Gone", role: "cashier", password: PASSWORD });
    await database.db.staffUser.update({ where: { email: "gone@example.com" }, data: { isActive: false } });

    const answers = [
      await login({ email: EMAIL, password: "the-wrong-password" }).expect(401),
      await login({ email: "nobody@example.com", password: PASSWORD }).expect(401),
      await login({ email: "gone@example.com", password: PASSWORD }).expect(401),
    ].map((answer) => ({ ...(answer.body as Record<string, unknown>), instance: "", requestId: "" }));

    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect((answers[0] as { code?: string }).code).toBe("SIGN_IN_FAILED");
  });

  test("never writes the password anywhere", async () => {
    await login({ email: EMAIL, password: "hunter2-is-a-secret" }).expect(401);
    await login().expect(200);
    expect(logs()).not.toContain("hunter2-is-a-secret");
    expect(logs()).not.toContain(PASSWORD);
    const stored = await database.db.staffUser.findUniqueOrThrow({ where: { id: userId }, select: { password: true } });
    expect(stored.password.startsWith("$argon2id$")).toBe(true);
  });

  test("only happens from the admin site, whatever else CORS allows", async () => {
    const refused = await login().set("Origin", "http://localhost:3000").expect(403);
    expect((refused.body as { code?: string }).code).toBe("WRONG_ORIGIN");
    await api().post("/v1/admin/auth/refresh").set("Origin", "http://localhost:3000").expect(403);
    await api().post("/v1/admin/auth/logout").set("Origin", "http://localhost:3000").expect(403);
    // From the admin site, and from anything that is not a browser, it is fine.
    await login().set("Origin", "https://admin.example.com").expect(200);
    await login().expect(200);
  });

  test("is held back after ten tries a minute from one caller", async () => {
    limiting = true;
    const codes: number[] = [];
    for (let attempt = 0; attempt < 12; attempt += 1) codes.push((await login({ email: "nobody@example.com", password: PASSWORD })).status);
    expect(codes.slice(0, 10).every((code) => code === 401)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
});

describe("five wrong passwords", () => {
  const wrong = () => login({ email: EMAIL, password: "the-wrong-password" });

  test("lock the account for fifteen minutes, then let it go again (AC-4.1-3)", async () => {
    for (let attempt = 0; attempt < MAX_FAILURES; attempt += 1) await wrong().expect(401);

    const locked = await database.db.staffUser.findUniqueOrThrow({ where: { id: userId }, select: { lockedUntil: true } });
    expect(locked.lockedUntil?.toISOString()).toBe(new Date(NOON.getTime() + LOCK_MINUTES * MINUTE).toISOString());

    // The right password is refused while the lock holds, and says nothing new.
    const refused = await login().expect(401);
    expect((refused.body as { code?: string }).code).toBe("SIGN_IN_FAILED");

    later(LOCK_MINUTES - 1);
    await login().expect(401);

    later(2);
    await login().expect(200);
    const after = await database.db.staffUser.findUniqueOrThrow({ where: { id: userId }, select: { lockedUntil: true, failedAttempts: true } });
    expect(after).toEqual({ lockedUntil: null, failedAttempts: 0 });
  });

  test("are written to the action log, the fifth one as a lock", async () => {
    for (let attempt = 0; attempt < MAX_FAILURES; attempt += 1) await wrong().expect(401);
    const rows = await actions();
    expect(rows.map(({ action }) => action)).toEqual([
      ...Array.from({ length: MAX_FAILURES - 1 }, () => "auth.login_failed"),
      "auth.locked",
    ]);
    expect(rows.at(-1)?.after).toEqual({ lockedForMinutes: LOCK_MINUTES });
  });

  test("close every session the person already had open", async () => {
    const session = await login().expect(200);
    for (let attempt = 0; attempt < MAX_FAILURES; attempt += 1) await wrong().expect(401);
    await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(session)).expect(401);
  });

  test("start again from zero after the lock runs out", async () => {
    for (let attempt = 0; attempt < MAX_FAILURES; attempt += 1) await wrong().expect(401);
    later(LOCK_MINUTES + 1);
    await wrong().expect(401);
    const user = await database.db.staffUser.findUniqueOrThrow({ where: { id: userId }, select: { failedAttempts: true, lockedUntil: true } });
    expect(user).toEqual({ failedAttempts: 1, lockedUntil: null });
  });

  test("do not count while the account is already locked", async () => {
    for (let attempt = 0; attempt < MAX_FAILURES + 3; attempt += 1) await wrong().expect(401);
    const user = await database.db.staffUser.findUniqueOrThrow({ where: { id: userId }, select: { failedAttempts: true } });
    expect(user.failedAttempts).toBe(0);
  });
});

describe("the refresh pass", () => {
  test("is swapped for a new one, and the old one stops working", async () => {
    const first = await login().expect(200);
    const second = await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(first)).expect(200);
    expect(cookieOf(second)).not.toBe(cookieOf(first));
    expect((second.body as { user: { email: string } }).user.email).toBe(EMAIL);

    await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(first)).expect(401);
  });

  test("used twice kills the whole family (AC-4.1-2)", async () => {
    const first = await login().expect(200);
    const second = await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(first)).expect(200);
    const third = await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(second)).expect(200);

    // Someone uses the stolen copy from two swaps ago.
    const reuse = await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(first)).expect(401);
    expect((reuse.body as { code?: string }).code).toBe("SESSION_ENDED");

    // The newest one, in the real person's browser, is now dead too.
    await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(third)).expect(401);

    const rows = await database.db.refreshToken.findMany({ select: { revokedReason: true } });
    expect(rows).toHaveLength(3);
    expect(rows.every(({ revokedReason }) => revokedReason !== null)).toBe(true);
    expect((await actions()).map(({ action }) => action)).toContain("auth.refresh_reuse");
  });

  test("runs out after seven days", async () => {
    const first = await login().expect(200);
    later(7 * 24 * 60 + 1);
    await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(first)).expect(401);
  });

  test("stops at once when the person is switched off", async () => {
    const first = await login().expect(200);
    await started.app.get(StaffService).setActive(null, userId, false, null);
    await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(first)).expect(401);
  });

  test("is refused, and the cookie cleared, when there is no cookie at all", async () => {
    const answer = await api().post("/v1/admin/auth/refresh").expect(401);
    expect((answer.body as { code?: string }).code).toBe("SESSION_ENDED");
    expect(cookieOf(answer)).toBe("sc_refresh=");
  });
});

describe("signing out", () => {
  test("ends the session and clears the cookie", async () => {
    const session = await login().expect(200);
    const out = await api().post("/v1/admin/auth/logout").set("Cookie", cookieOf(session)).expect(204);
    expect(cookieOf(out)).toBe("sc_refresh=");
    await api().post("/v1/admin/auth/refresh").set("Cookie", cookieOf(session)).expect(401);
    expect((await actions()).map(({ action }) => action)).toEqual(["auth.login", "auth.logout"]);
    // A tab that tries to renew after another tab signed out is not treated as a theft.
    expect((await actions()).map(({ action }) => action)).not.toContain("auth.refresh_reuse");
  });

  test("says nothing when there is no session to end", async () => {
    await api().post("/v1/admin/auth/logout").expect(204);
    await api().post("/v1/admin/auth/logout").set("Cookie", "sc_refresh=made-up").expect(204);
  });
});

describe("who am I", () => {
  test("names the person and every right they have", async () => {
    const { body } = await login().expect(200);
    const pass = (body as { accessToken: string }).accessToken;
    const answer = await api().get("/v1/admin/auth/me").set("Authorization", `Bearer ${pass}`).expect(200);
    expect((answer.body as { user: { email: string; permissions: string[] } }).user).toEqual({
      id: userId,
      email: EMAIL,
      name: "Mina",
      role: "manager",
      permissions: [...permissionsOf("manager")].sort(),
      permissionVersion: 1,
    });
  });

  test("needs a pass", async () => {
    await api().get("/v1/admin/auth/me").expect(401);
  });

  test("shows the new rights straight after a change of role (AC-4.1-4)", async () => {
    const { body } = await login().expect(200);
    await started.app.get(StaffService).changeRole(userId, userId, "cashier", "127.0.0.1");

    const answer = await api()
      .get("/v1/admin/auth/me")
      .set("Authorization", `Bearer ${(body as { accessToken: string }).accessToken}`)
      .expect(200);
    const user = (answer.body as { user: { role: string; permissionVersion: number } }).user;
    expect(user.role).toBe("cashier");
    expect(user.permissionVersion).toBe(2);

    expect(await actions()).toEqual([
      { action: "auth.login", actorId: userId, before: null, after: { role: "manager" } },
      { action: "staff.role_changed", actorId: userId, before: { role: "manager" }, after: { role: "cashier" } },
    ]);
  });
});

describe("the first super admin", () => {
  test("is made once from the email in the settings, with a password shown only then", async () => {
    const password = await seedSuperAdmin(database.db, "boss@example.com", "The Boss");
    expect(password).toHaveLength(20);

    const row = await database.db.staffUser.findUniqueOrThrow({
      where: { email: "boss@example.com" },
      select: { mustChangePassword: true, password: true, role: { select: { name: true } } },
    });
    expect(row.role.name).toBe("super_admin");
    expect(row.mustChangePassword).toBe(true);
    expect(row.password).not.toContain(password ?? "");

    await login({ email: "boss@example.com", password }).expect(200);
    // Running the seed again leaves the password alone.
    expect(await seedSuperAdmin(database.db, "boss@example.com", "The Boss")).toBeNull();
    await login({ email: "boss@example.com", password }).expect(200);
  });

  test("is not made at all when no email is set", async () => {
    expect(await seedSuperAdmin(database.db, undefined, undefined)).toBeNull();
    expect(await database.db.staffUser.count()).toBe(1);
  });
});

describe("a customer's phone code", () => {
  const ask = () => api().post("/v1/otp/request").send({ phone: PHONE });
  const verify = (code: string) => api().post("/v1/otp/verify").send({ phone: PHONE, code });

  beforeEach(async () => {
    await database.db.shopSettings.updateMany({ data: { codOtpRequired: true } });
  });

  test("is accepted once it has been sent", async () => {
    await ask().expect(200);
    const answer = await verify(sent[0]?.code ?? "").expect(200);
    expect(answer.body).toEqual({ verified: true });
  });

  test("is refused when it is wrong, and gives out after three guesses", async () => {
    await ask().expect(200);
    const right = sent[0]?.code ?? "";
    const wrong = right === "000000" ? "000001" : "000000";
    for (let guess = 0; guess < 3; guess += 1) {
      const answer = await verify(wrong).expect(422);
      expect((answer.body as { code?: string }).code).toBe("PHONE_CODE_WRONG");
    }
    // The fourth try is refused even with the right code.
    await verify(right).expect(422);
  });

  test("is refused five minutes after it was sent", async () => {
    await ask().expect(200);
    later(6);
    await verify(sent[0]?.code ?? "").expect(422);
  });

  test("is not used up by checking it, so the order can still present it", async () => {
    await ask().expect(200);
    await verify(sent[0]?.code ?? "").expect(200);
    const row = await database.db.phoneCode.findFirstOrThrow({ where: { phoneE164: PHONE } });
    expect(row.consumedAt).toBeNull();
  });

  test("never appears in the logs next to the phone number", async () => {
    await ask().expect(200);
    await verify(sent[0]?.code ?? "").expect(200);
    expect(logs()).not.toContain(PHONE);
  });
});
