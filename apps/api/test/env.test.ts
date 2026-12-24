import { describe, expect, test } from "vitest";
import { InvalidEnvError, parseEnv } from "../src/config/env.js";
import { variables } from "./support.js";

const failure = (change: Record<string, string | undefined>) => {
  try {
    parseEnv({ ...variables, ...change });
  } catch (error) {
    if (error instanceof InvalidEnvError) return error.message;
    throw error;
  }
  return "accepted";
};

test("reads a valid environment and fills in the optional values", () => {
  const env = parseEnv(variables);
  expect(env).toMatchObject({ PORT: 4000, TRUST_PROXY_HOPS: 0, CORS_ORIGINS: ["http://localhost:3000", "https://admin.example.com"] });
  expect(env).toMatchObject({ MAPS_FAILURE_POLICY: "FAIL_CLOSED" });
  expect(parseEnv({ ...variables, GOOGLE_MAPS_SERVER_KEY: " " }).GOOGLE_MAPS_SERVER_KEY).toBeUndefined();
});

describe("AC-1.5-3 names the variable that is wrong", () => {
  test.each(["NODE_ENV", "DATABASE_URL", "REDIS_URL", "CORS_ORIGINS", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"])("%s missing", (name) =>
    expect(failure({ [name]: undefined })).toContain(`${name}: missing`),
  );

  test.each([
    ["NODE_ENV", "staging"],
    ["DATABASE_URL", "mysql://localhost/shop"],
    ["DATABASE_URL", "not a url"],
    ["REDIS_URL", "http://localhost:6379"],
    ["PORT", "70000"],
    ["CORS_ORIGINS", "*"],
    ["CORS_ORIGINS", "https://example.com/"],
    ["CORS_ORIGINS", " , "],
    ["TRUST_PROXY_HOPS", "-1"],
    ["JWT_ACCESS_SECRET", "short"],
    ["MAPS_FAILURE_POLICY", "GUESS"],
    ["PAYMENT_TIMEOUT_MINUTES", "0"],
    ["API_PUBLIC_URL", "https://api.example.com/v1"],
    ["JAZZCASH_CHECKOUT_URL", "http://pay.example.com/"],
  ])("%s = %j", (name, value) => expect(failure({ [name]: value })).toMatch(new RegExp(`^  ${name}: `, "m")));

  test("reports every problem at once, and never the value", () => {
    const message = failure({ DATABASE_URL: "mysql://user:hunter2@localhost/shop", REDIS_URL: undefined });
    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("REDIS_URL");
    expect(message).not.toContain("hunter2");
  });
});

test("production refuses the example secrets, development accepts them", () => {
  const JWT_ACCESS_SECRET = "change-me-to-a-long-random-access-secret";
  expect(failure({ JWT_ACCESS_SECRET, NODE_ENV: "production" })).toContain("JWT_ACCESS_SECRET: Still the example value");
  expect(failure({ JWT_ACCESS_SECRET, NODE_ENV: "development" })).toBe("accepted");
});

test("JazzCash is all or nothing, and empty lines in .env mean nothing", () => {
  const names = ["JAZZCASH_MERCHANT_ID", "JAZZCASH_PASSWORD", "JAZZCASH_INTEGRITY_SALT", "API_PUBLIC_URL", "STOREFRONT_URL"];
  expect(failure(Object.fromEntries(names.map((name) => [name, ""])))).toBe("accepted");
  const message = failure({ JAZZCASH_INTEGRITY_SALT: "hunter2" });
  for (const name of names.filter((name) => name !== "JAZZCASH_INTEGRITY_SALT")) expect(message).toContain(`${name}: `);
  expect(message).not.toContain("hunter2");
  expect(failure({ JAZZCASH_MERCHANT_ID: "m", JAZZCASH_PASSWORD: "p", JAZZCASH_INTEGRITY_SALT: "s", API_PUBLIC_URL: "https://api.example.com", STOREFRONT_URL: "https://example.com" })).toBe("accepted");
});
