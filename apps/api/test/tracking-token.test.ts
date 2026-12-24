import { describe, expect, test } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { TOKEN_MINUTES, TrackingTokens } from "../src/modules/realtime/tracking-token.js";
import { variables } from "./support.js";

const env = parseEnv(variables);
const tokens = new TrackingTokens(env);
const other = new TrackingTokens({ ...env, TRACK_TOKEN_SECRET: "another-tracking-secret-0123456789" });

const CODE = "SC-7K2M9X";

describe("the pass for live updates", () => {
  test("opens the order it was made for, and nothing else", () => {
    const { token } = tokens.issue(CODE);
    expect(tokens.read(token)).toBe(CODE);
    expect(tokens.read(tokens.issue("SC-AAAAAA").token)).toBe("SC-AAAAAA");
  });

  test("stops working when its time is up", () => {
    const now = new Date("2026-12-24T10:00:00.000Z");
    const { token, expiresAt } = tokens.issue(CODE, now);
    expect(expiresAt.getTime() - now.getTime()).toBe(TOKEN_MINUTES * 60_000);
    expect(tokens.read(token, new Date(expiresAt.getTime() - 1))).toBe(CODE);
    expect(tokens.read(token, expiresAt)).toBeNull();
  });

  test("is refused when anything about it is changed", () => {
    const { token } = tokens.issue(CODE);
    const [code, expiry, signature] = token.split(".");
    expect(tokens.read(`SC-AAAAAA.${expiry}.${signature}`)).toBeNull();
    expect(tokens.read(`${code}.${Number(expiry) + 60_000}.${signature}`)).toBeNull();
    expect(tokens.read(`${code}.${expiry}.${signature?.slice(0, -1)}x`)).toBeNull();
    expect(tokens.read(token.toUpperCase())).toBeNull();
  });

  test("made with another secret is refused", () => {
    expect(other.read(tokens.issue(CODE).token)).toBeNull();
    expect(tokens.read(other.issue(CODE).token)).toBeNull();
  });

  test("nonsense is refused instead of throwing", () => {
    for (const value of ["", "...", "a.b.c", "SC-7K2M9X", null, undefined, 42, {}]) expect(tokens.read(value)).toBeNull();
  });

  test("holds no personal data", () => {
    expect(tokens.issue(CODE).token.startsWith(`${CODE}.`)).toBe(true);
    expect(tokens.issue(CODE).token).not.toContain(env.TRACK_TOKEN_SECRET);
  });
});
