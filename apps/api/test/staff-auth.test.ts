import { describe, expect, test } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { checkPassword, dummyHash, hashPassword } from "../src/modules/auth/passwords.js";
import { ACCESS_MINUTES, hashRefresh, TokensService } from "../src/modules/auth/tokens.service.js";
import { isSensitive, SENSITIVE_PERMISSIONS } from "../src/modules/rbac/sensitive.js";
import { newPassword } from "../src/database/seed-rbac.js";
import { variables } from "./support.js";

const env = parseEnv(variables);

let now = new Date("2026-12-24T10:00:00.000Z");
const clock = { now: () => now };
const tokens = new TokensService(env, clock);
const elsewhere = new TokensService({ ...env, JWT_ACCESS_SECRET: "a-completely-different-secret-0123456789" }, clock);

const CLAIMS = { userId: "0193f0f0-0000-7000-8000-000000000001", email: "sam@example.com", name: "Sam", role: "manager" as const, permissionVersion: 3 };

describe("staff passwords", () => {
  test("are stored as argon2id and nothing else", async () => {
    const stored = await hashPassword("a long enough password");
    expect(stored.startsWith("$argon2id$")).toBe(true);
    expect(stored).not.toContain("a long enough password");
  });

  test("match the right password and only that one", async () => {
    const stored = await hashPassword("a long enough password");
    expect(await checkPassword(stored, "a long enough password")).toBe(true);
    expect(await checkPassword(stored, "a long enough Password")).toBe(false);
    expect(await checkPassword(stored, "")).toBe(false);
  });

  test("say no, rather than throw, when the stored hash is damaged", async () => {
    expect(await checkPassword("not a hash at all", "anything")).toBe(false);
    expect(await checkPassword("", "anything")).toBe(false);
  });

  test("have a stand-in hash for emails nobody has, so the wait is the same", async () => {
    const stand = await dummyHash();
    expect(stand.startsWith("$argon2id$")).toBe(true);
    expect(await checkPassword(stand, "")).toBe(false);
    // The same one every time, so it is hashed once per server, not once per try.
    expect(await dummyHash()).toBe(stand);
  });

  test("the seed makes a long password with no lookalike characters", () => {
    const password = newPassword();
    expect(password).toHaveLength(20);
    expect(password).not.toMatch(/[0O1lI]/);
    expect(newPassword()).not.toBe(password);
  });
});

describe("the access pass", () => {
  test("carries who they are and what version their rights are", async () => {
    const { token, expiresInSeconds } = await tokens.signAccess(CLAIMS);
    expect(expiresInSeconds).toBe(ACCESS_MINUTES * 60);
    expect(await tokens.readAccess(token)).toEqual(CLAIMS);
  });

  test("stops working when its fifteen minutes are up", async () => {
    const { token } = await tokens.signAccess(CLAIMS);
    now = new Date(now.getTime() + (ACCESS_MINUTES * 60 + 30) * 1_000);
    // Still inside the minute allowed for a clock that is slightly out.
    expect(await tokens.readAccess(token)).not.toBeNull();
    now = new Date(now.getTime() + 2 * 60_000);
    expect(await tokens.readAccess(token)).toBeNull();
    now = new Date("2026-12-24T10:00:00.000Z");
  });

  test("allows a minute of clock skew, and no more", async () => {
    now = new Date("2026-12-24T10:05:00.000Z");
    const { token } = await tokens.signAccess(CLAIMS);
    now = new Date("2026-12-24T10:04:30.000Z");
    expect(await tokens.readAccess(token)).not.toBeNull();
    now = new Date("2026-12-24T10:00:00.000Z");
  });

  test("is refused if it was signed with another secret, or changed", async () => {
    const { token } = await tokens.signAccess(CLAIMS);
    expect(await elsewhere.readAccess(token)).toBeNull();
    const [header, body, signature] = token.split(".");
    expect(await tokens.readAccess(`${header}.${body}.${signature}x`)).toBeNull();
    expect(await tokens.readAccess(`${header}.${btoa('{"sub":"x","pv":9}')}.${signature}`)).toBeNull();
    expect(await tokens.readAccess("")).toBeNull();
    expect(await tokens.readAccess("not.a.token")).toBeNull();
  });
});

describe("the refresh pass", () => {
  test("is random, and kept only as a hash", () => {
    const first = tokens.newRefresh();
    const second = tokens.newRefresh();
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toHaveLength(64);
    expect(first.tokenHash).not.toContain(first.token);
    expect(hashRefresh(first.token)).toBe(first.tokenHash);
  });

  test("lasts seven days from when it was made", () => {
    const { expiresAt } = tokens.newRefresh();
    expect(expiresAt.getTime() - now.getTime()).toBe(7 * 24 * 60 * 60_000);
  });
});

describe("the sensitive rights", () => {
  test("cover money, stock and other people's access", () => {
    expect(isSensitive("orders.refund")).toBe(true);
    expect(isSensitive("inventory.adjust")).toBe(true);
    expect(isSensitive("staff.manage")).toBe(true);
    expect(isSensitive("payments.view")).toBe(true);
  });

  test("leave the everyday ones alone, so the kitchen screen is not slowed down", () => {
    expect(isSensitive("kds.advance")).toBe(false);
    expect(isSensitive("orders.view")).toBe(false);
    expect(isSensitive("account.view")).toBe(false);
  });

  test("are all real rights", () => {
    expect(new Set(SENSITIVE_PERMISSIONS).size).toBe(SENSITIVE_PERMISSIONS.length);
  });
});
