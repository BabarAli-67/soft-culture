import { describe, expect, test } from "vitest";
import { DELIVERY_MINUTES, hasStopped, minutesLeft, ORDER_STATUSES, type OrderStatus, trackSteps } from "../src/index.js";

const PREP = 12;
const now = new Date("2026-12-24T10:00:00.000Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe("the row of steps", () => {
  test("ends in delivered for delivery and picked up for pickup", () => {
    expect(trackSteps("DELIVERY")).toEqual(["PLACED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(trackSteps("PICKUP")).toEqual(["PLACED", "PREPARING", "READY", "PICKED_UP"]);
  });

  test("never shows a step an order of that kind cannot reach", () => {
    expect(trackSteps("PICKUP")).not.toContain("OUT_FOR_DELIVERY");
    expect(trackSteps("DELIVERY")).not.toContain("PICKED_UP");
  });

  test("leaves out the statuses that are not part of the journey", () => {
    const shown = new Set([...trackSteps("DELIVERY"), ...trackSteps("PICKUP")]);
    const left = ORDER_STATUSES.filter((status) => !shown.has(status));
    expect(left).toEqual(["PENDING_PAYMENT", "CANCELLED", "REFUNDED"]);
  });

  test("knows which endings stop the order", () => {
    expect(hasStopped("CANCELLED")).toBe(true);
    expect(hasStopped("REFUNDED")).toBe(true);
    for (const status of trackSteps("DELIVERY")) expect(hasStopped(status)).toBe(false);
  });
});

describe("how much longer to wait", () => {
  const wait = (status: OrderStatus, options: { type?: "DELIVERY" | "PICKUP"; placedAt?: Date | null } = {}) =>
    minutesLeft({
      status,
      type: options.type ?? "PICKUP",
      placedAt: "placedAt" in options ? (options.placedAt ?? null) : minutesAgo(0),
      prepTargetMinutes: PREP,
      now,
    });

  test("counts down from the kitchen's target", () => {
    expect(wait("PLACED")).toBe(PREP);
    expect(wait("PREPARING", { placedAt: minutesAgo(5) })).toBe(PREP - 5);
  });

  test("adds the road for a delivery", () => {
    expect(wait("PLACED", { type: "DELIVERY" })).toBe(PREP + DELIVERY_MINUTES);
    expect(wait("READY", { type: "DELIVERY" })).toBe(DELIVERY_MINUTES);
    expect(wait("READY")).toBe(0);
  });

  test("never goes below zero, however late the order is", () => {
    expect(wait("PREPARING", { placedAt: minutesAgo(90) })).toBe(0);
  });

  test("says nothing when there is nothing left to wait for", () => {
    for (const status of ["PENDING_PAYMENT", "DELIVERED", "PICKED_UP", "CANCELLED", "REFUNDED"] as const) {
      expect(wait(status)).toBeUndefined();
    }
  });

  test("says nothing while the order has not been placed", () => {
    expect(wait("PLACED", { placedAt: null })).toBeUndefined();
  });
});
