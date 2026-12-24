import { expect, test } from "vitest";
import { paymentView, waitBefore } from "./payment-state";

test.each([
  ["PENDING_PAYMENT", "UNPAID", "waiting"],
  ["PENDING_PAYMENT", "FAILED", "failed"],
  ["PENDING_PAYMENT", "FLAGGED", "checking"],
  // Paid after the order was cancelled: they must not be told that nothing happened.
  ["CANCELLED", "FLAGGED", "checking"],
  ["CANCELLED", "FAILED", "settled"],
  ["PLACED", "PAID", "settled"],
  ["PLACED", "COD_PENDING", "settled"],
] as const)("%s and %s: %s", (status, paymentStatus, view) => expect(paymentView({ status, paymentStatus })).toBe(view));

test("it asks at most ten times a minute, which is the API's limit", () => {
  let [time, questions] = [0, 1];
  while ((time += waitBefore(questions - 1)) <= 60_000) questions += 1;
  expect(questions).toBeLessThan(10);
});
