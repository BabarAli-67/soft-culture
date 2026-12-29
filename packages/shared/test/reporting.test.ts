import { describe, expect, it } from "vitest";
import {
  averageOrderPaisa,
  beforeOf,
  changePercent,
  dayOf,
  daysBetween,
  daysOf,
  rangeProblem,
  shiftDay,
  spanOf,
  startOfDay,
} from "../src/reporting.js";

const PKT = "Asia/Karachi";
/** Karachi is five hours ahead, so its midnight is 19:00 UTC the day before. */
const NOON = new Date("2026-12-23T07:00:00Z");

describe("midnight where the shop is", () => {
  it("starts the day at 19:00 UTC the evening before", () => {
    expect(startOfDay("2026-12-23", PKT).toISOString()).toBe("2026-12-22T19:00:00.000Z");
  });

  it("knows which day an instant falls on", () => {
    expect(dayOf(NOON, PKT)).toBe("2026-12-23");
    // Ten at night UTC is already three in the morning the next day in Karachi.
    expect(dayOf(new Date("2026-12-23T22:00:00Z"), PKT)).toBe("2026-12-24");
  });

  it("refuses something that is not a date", () => {
    expect(() => startOfDay("not-a-day", PKT)).toThrow();
  });
});

describe("what a range covers", () => {
  it("today is one day", () => {
    expect(daysOf({ range: "today" }, NOON, PKT)).toEqual({ from: "2026-12-23", to: "2026-12-23" });
  });

  it("seven days includes today, so it reaches back six", () => {
    expect(daysOf({ range: "7d" }, NOON, PKT)).toEqual({ from: "2026-12-17", to: "2026-12-23" });
  });

  it("thirty days reaches back twenty-nine", () => {
    expect(daysOf({ range: "30d" }, NOON, PKT)).toEqual({ from: "2026-11-24", to: "2026-12-23" });
  });

  it("all time starts the day the shop opened", () => {
    expect(daysOf({ range: "all" }, NOON, PKT).from).toBe("2026-01-01");
  });

  it("runs from midnight to the midnight after the last day", () => {
    const span = spanOf({ range: "today" }, NOON, PKT);
    expect(span.start.toISOString()).toBe("2026-12-22T19:00:00.000Z");
    expect(span.end.toISOString()).toBe("2026-12-23T19:00:00.000Z");
  });
});

describe("the stretch before", () => {
  it("is the same length, ending where this one starts", () => {
    const before = beforeOf({ range: "7d" }, NOON, PKT);
    expect(before.start.toISOString()).toBe("2026-12-09T19:00:00.000Z");
    expect(before.end.toISOString()).toBe("2026-12-16T19:00:00.000Z");
  });

  it("compares yesterday with today", () => {
    const before = beforeOf({ range: "today" }, NOON, PKT);
    expect(before.start.toISOString()).toBe("2026-12-21T19:00:00.000Z");
    expect(before.end.toISOString()).toBe("2026-12-22T19:00:00.000Z");
  });
});

describe("a custom range", () => {
  it("is fine when it reads forwards and is not too long", () => {
    expect(rangeProblem({ range: "custom", from: "2026-01-01", to: "2026-03-01" })).toBeNull();
  });

  it("needs both days", () => {
    expect(rangeProblem({ range: "custom", from: "2026-01-01" })).toBe("NEEDS_DATES");
  });

  it("refuses a last day before the first", () => {
    expect(rangeProblem({ range: "custom", from: "2026-03-01", to: "2026-01-01" })).toBe("BACK_TO_FRONT");
  });

  it("refuses more than a year and a leap day", () => {
    expect(rangeProblem({ range: "custom", from: "2026-01-01", to: "2026-12-31" })).toBeNull();
    expect(rangeProblem({ range: "custom", from: "2026-01-01", to: "2027-01-02" })).toBe("TOO_LONG");
  });

  it("counts both ends", () => {
    expect(daysBetween("2026-12-23", "2026-12-23")).toBe(1);
    expect(daysBetween("2026-12-17", "2026-12-23")).toBe(7);
  });

  it("walks days without tripping over a month end", () => {
    expect(shiftDay("2026-02-28", 1)).toBe("2026-03-01");
    expect(shiftDay("2026-01-01", -1)).toBe("2025-12-31");
  });
});

describe("the figures themselves", () => {
  it("says how much a number moved", () => {
    expect(changePercent(150, 100)).toBe(50);
    expect(changePercent(75, 100)).toBe(-25);
    expect(changePercent(100, 100)).toBe(0);
  });

  it("says nothing rather than infinity when there was nothing before", () => {
    expect(changePercent(100, 0)).toBeNull();
  });

  it("averages an order, and calls nothing nothing", () => {
    expect(averageOrderPaisa(10_000, 4)).toBe(2_500);
    expect(averageOrderPaisa(10_001, 3)).toBe(3_334);
    expect(averageOrderPaisa(0, 0)).toBe(0);
  });
});
