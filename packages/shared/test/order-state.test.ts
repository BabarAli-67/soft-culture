import { describe, expect, test } from "vitest";
import {
  assertPaymentTransition,
  assertTransition,
  nextStatuses,
  triggerFor,
  ORDER_STATUSES,
  ORDER_TYPES,
  type OrderStatus,
  type OrderType,
  PAYMENT_STATUSES,
  type PaymentStatus,
  PERMISSIONS,
  type Trigger,
} from "../src/index.js";

/** Typed out from MASTER_SPEC, not derived from the code. */
const LEGAL: [from: OrderStatus, to: OrderStatus, by: Trigger, types: OrderType[]][] = [
  ["PENDING_PAYMENT", "PLACED", "system", ["DELIVERY", "PICKUP"]],
  ["PENDING_PAYMENT", "CANCELLED", "system", ["DELIVERY", "PICKUP"]],
  ["PLACED", "PREPARING", "kds.advance", ["DELIVERY", "PICKUP"]],
  ["PLACED", "CANCELLED", "orders.cancel", ["DELIVERY", "PICKUP"]],
  ["PREPARING", "READY", "kds.advance", ["DELIVERY", "PICKUP"]],
  ["PREPARING", "CANCELLED", "orders.cancel", ["DELIVERY", "PICKUP"]],
  ["READY", "OUT_FOR_DELIVERY", "delivery.assign", ["DELIVERY"]],
  ["READY", "PICKED_UP", "kds.advance", ["PICKUP"]],
  ["OUT_FOR_DELIVERY", "DELIVERED", "delivery.complete", ["DELIVERY", "PICKUP"]],
  ["DELIVERED", "REFUNDED", "orders.refund", ["DELIVERY", "PICKUP"]],
  ["PICKED_UP", "REFUNDED", "orders.refund", ["DELIVERY", "PICKUP"]],
];
const triggers: Trigger[] = ["system", ...PERMISSIONS];

describe("AC-1.4-3 order transitions", () => {
  test.each(LEGAL)("%s to %s by %s", (from, to, by, types) => {
    for (const type of types) expect(() => assertTransition(from, to, by, type)).not.toThrow();
  });

  test("every other combination of status, permission and order type throws", () => {
    let legal = 0;
    let illegal = 0;
    for (const from of ORDER_STATUSES)
      for (const to of ORDER_STATUSES)
        for (const by of triggers)
          for (const type of ORDER_TYPES) {
            if (LEGAL.some((row) => row[0] === from && row[1] === to && row[2] === by && row[3].includes(type))) {
              legal++;
              continue;
            }
            illegal++;
            expect(() => assertTransition(from, to, by, type), `${from} to ${to} by ${by} (${type})`).toThrow(
              expect.objectContaining({ name: "OrderStateError" }),
            );
          }
    expect(legal).toBe(20);
    expect(illegal).toBe(9 * 9 * triggers.length * 2 - 20);
  });

  test("the error says which rule was broken", () => {
    const code = (value: string) => expect.objectContaining({ code: value });
    expect(() => assertTransition("DELIVERED", "PREPARING", "kds.advance", "DELIVERY")).toThrow(code("ILLEGAL_TRANSITION"));
    expect(() => assertTransition("READY", "PICKED_UP", "kds.advance", "DELIVERY")).toThrow(code("WRONG_ORDER_TYPE"));
    expect(() => assertTransition("PLACED", "CANCELLED", "kds.advance", "PICKUP")).toThrow(code("WRONG_PERMISSION"));
  });
});

test("nextStatuses follows the order type and ends at terminal states", () => {
  expect(nextStatuses("READY", "DELIVERY")).toEqual(["OUT_FOR_DELIVERY"]);
  expect(nextStatuses("READY", "PICKUP")).toEqual(["PICKED_UP"]);
  expect(nextStatuses("PLACED", "PICKUP")).toEqual(["PREPARING", "CANCELLED"]);
  expect([...nextStatuses("CANCELLED", "PICKUP"), ...nextStatuses("REFUNDED", "DELIVERY")]).toEqual([]);
});

test("AC-1.4-3 payment transitions", () => {
  const legal = [
    ...["UNPAID>PAID", "UNPAID>FAILED", "UNPAID>FLAGGED", "FAILED>UNPAID", "FAILED>PAID", "FAILED>FLAGGED"],
    ...["COD_PENDING>COLLECTED", "PAID>REFUNDED", "COLLECTED>REFUNDED"],
  ];
  const allowed: string[] = [];
  const attempt = (from: PaymentStatus, to: PaymentStatus) => assertPaymentTransition(from, to);
  for (const from of PAYMENT_STATUSES)
    for (const to of PAYMENT_STATUSES) {
      if (legal.includes(`${from}>${to}`)) {
        attempt(from, to);
        allowed.push(`${from}>${to}`);
      } else expect(() => attempt(from, to), `${from} to ${to}`).toThrow(expect.objectContaining({ code: "ILLEGAL_TRANSITION" }));
    }
  expect(allowed.sort()).toEqual(legal.sort());
});

test("triggerFor names the right a move needs, and nothing for a move that cannot happen", () => {
  // A move the type allows: the right that may make it.
  expect(triggerFor("READY", "OUT_FOR_DELIVERY", "DELIVERY")).toBe("delivery.assign");
  // The same move on a pickup order: there is no such move.
  expect(triggerFor("READY", "OUT_FOR_DELIVERY", "PICKUP")).toBeNull();
  // A move that is not in the table at all.
  expect(triggerFor("DELIVERED", "PLACED", "DELIVERY")).toBeNull();
});
