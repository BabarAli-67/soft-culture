import type { CartQuoteResponse } from "@sc/shared";
import { describe, expect, test } from "vitest";
import { holdAttempt, isFinal, newKey, parseAttempt, releaseAttempt } from "./attempt";
import { type Details, errorsIn, tidyPhone } from "./details";
import { quoteDiff } from "./quote-diff";

const good: Details = { name: "Ayesha", phone: "0300-1234567", type: "DELIVERY", address: "12 Main Boulevard", point: { lat: 31.5, lng: 74.3 }, code: null, tableNumber: null, tableCount: 0 };

describe("what has to be fixed", () => {
  test("nothing, when it is all there", () => expect(errorsIn(good)).toEqual({}));
  test("everything, when it is empty", () =>
    expect(Object.keys(errorsIn({ name: " ", phone: "", type: "DELIVERY", address: "", point: null, code: "", tableNumber: null, tableCount: 0 }))).toEqual(["name", "phone", "address", "pin", "code"]));
  test("pickup needs no address", () => expect(errorsIn({ ...good, type: "PICKUP", address: "", point: null })).toEqual({}));
  test("AC-3.4-5 the phone code is six digits, when there is one to give", () => {
    expect(errorsIn({ ...good, code: "12345" })).toEqual({ code: "Enter the 6 digits we sent to your phone." });
    expect(errorsIn({ ...good, code: "012345" })).toEqual({});
  });
  test("a phone is tidied once it is one", () => {
    expect(tidyPhone("0300 1234567")).toBe("+923001234567");
    expect(tidyPhone("0300 12")).toBe("0300 12");
  });
});

const quote = (change: Partial<CartQuoteResponse>, lineTotalPaisa = 1_000): CartQuoteResponse => ({
  lines: [{ productId: "p", name: "Guji", options: [], unitPricePaisa: lineTotalPaisa, qty: 1, lineTotalPaisa }],
  ...{ subtotalPaisa: 1_000, discountPaisa: 0, deliveryFeePaisa: 0, taxPaisa: 0, totalPaisa: 1_000, changes: [] },
  ...change,
});

test("AC-3.3-4 the change list has only what moved, the total last", () => {
  expect(quoteDiff(quote({}), quote({ subtotalPaisa: 1_200, deliveryFeePaisa: 300, totalPaisa: 1_500 }, 1_200))).toEqual([
    { label: "1 × Guji", fromPaisa: 1_000, toPaisa: 1_200 },
    { label: "Delivery", fromPaisa: 0, toPaisa: 300 },
    { label: "Total", fromPaisa: 1_000, toPaisa: 1_500 },
  ]);
  expect(quoteDiff(quote({}), quote({}))).toEqual([]);
});

describe("AC-3.3-1 an order without an answer", () => {
  const held = JSON.stringify({ key: "k", body: { lines: [] }, at: 0 });
  test("is kept for a retry, but not longer than the API remembers it", () => {
    expect(parseAttempt(held, 1_000)?.key).toBe("k");
    expect(parseAttempt(held, 24 * 3_600_000)).toBeNull();
  });
  test.each([null, "", "{", "null", "[]", '{"key":1}'])("junk is ignored: %j", (junk) => expect(parseAttempt(junk, 0)).toBeNull());

  test.each([
    [409, true],
    [422, true],
    [503, true],
    [429, false],
    [500, false],
  ])("status %i settles it: %s", (status, final) => expect(isFinal({ status })).toBe(final));

  test("a second click cannot replace the one still waiting", () => {
    const body = {
      ...{ contact: { name: "Ayesha", phone: "03001234567" }, fulfilment: { type: "PICKUP" as const }, lines: [] },
      ...{ paymentMethod: "COD" as const, reviewedTotalPaisa: 0 },
    };
    const first = holdAttempt(body);
    expect(first).not.toBeNull();
    expect(holdAttempt(body)).toBeNull();
    releaseAttempt();
    expect(holdAttempt(body)?.key).not.toBe(first?.key);
    releaseAttempt();
  });

  test("keys are UUIDs, with or without randomUUID", () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(newKey()).toMatch(uuid);
    const { randomUUID } = crypto;
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true, writable: true });
    expect(newKey()).toMatch(uuid);
    Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true, writable: true });
  });
});
