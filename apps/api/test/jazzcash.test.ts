import { describe, expect, test } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { LogCodeSender } from "../src/modules/payments/code-sender.js";
import { JazzCash, karachiStamp, secureHash } from "../src/modules/payments/providers/jazzcash.js";
import { variables } from "./support.js";

const keys = {
  ...{ JAZZCASH_MERCHANT_ID: "MC1", JAZZCASH_PASSWORD: "p", JAZZCASH_INTEGRITY_SALT: "test-salt-1" },
  ...{ API_PUBLIC_URL: "https://api.example.com", STOREFRONT_URL: "https://example.com" },
};
const jazzcash = new JazzCash(parseEnv({ ...variables, ...keys }));
const FIELDS = { pp_TxnRefNo: "T1", pp_ResponseCode: "000", pp_Amount: "465000", pp_MerchantID: "MC1", pp_BillReference: "SC7KQ2MX" };

/** Worked out with Python's hmac module over "test-salt-1&465000&SC7KQ2MX&MC1&000&T1". */
const HASH = "661255DCC13AE393EEEC772D161CFBCF74F4741DBABE8C765B1A0C79F7B9468C";

test("the signature matches one made by another program", () => {
  expect(secureHash(FIELDS, "test-salt-1")).toBe(HASH);
  // Empty fields, the signature itself and fields of others do not count.
  expect(secureHash({ ...FIELDS, pp_BankID: "", pp_SecureHash: "x", other: "y" }, "test-salt-1")).toBe(HASH);
});

/** However a message arrives, only its body is signed. */
const asRequest = (body: unknown) => ({ body, query: {}, headers: {}, raw: "" });

test("a signed message is read, in either letter case", () => {
  const expected = { reference: "T1", outcome: "PAID", amountPaisa: 465_000, orderCode: "SC-7KQ2MX", currency: null };
  expect(jazzcash.read(asRequest({ ...FIELDS, pp_SecureHash: HASH, extra: "not signed" }))).toMatchObject(expected);
  expect(jazzcash.read(asRequest({ ...FIELDS, pp_SecureHash: HASH.toLowerCase() })).raw).not.toHaveProperty("extra");
});

test.each([null, undefined, "text", [], { pp_SecureHash: HASH }, { ...FIELDS, pp_Amount: "465001", pp_SecureHash: HASH }])("refuses %j", (body) =>
  expect(() => jazzcash.read(asRequest(body))).toThrow(expect.objectContaining({ name: "BadSignatureError" })),
);

describe("details JazzCash is strict about", () => {
  test("times are Pakistan's, across midnight", () => expect(karachiStamp(new Date("2026-12-31T19:30:05Z"))).toBe("20270101003005"));
  test("references are 20 letters and digits, and differ", () => {
    const made = Array.from({ length: 200 }, () => jazzcash.newReference(new Date()));
    for (const reference of made) expect(reference).toMatch(/^[A-Z0-9]{20}$/);
    expect(new Set(made).size).toBe(200);
  });
  test("without keys it is not offered", () => expect(new JazzCash(parseEnv(variables)).ready).toBe(false));
});

test("the stand-in for sending codes refuses to pretend in production", async () => {
  const sender = new LogCodeSender({ ...parseEnv(variables), NODE_ENV: "production" });
  await expect(sender.send("+923001234567", "123456")).rejects.toThrow("No way to send");
});
