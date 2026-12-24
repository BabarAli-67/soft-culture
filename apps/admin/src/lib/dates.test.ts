import { describe, expect, test } from "vitest";
import { isRangeKey, karachiDay, karachiStart, rangeDays, rangeInstants, readRange } from "./dates";

/** The shop's day is a Karachi day, whatever the laptop is set to. */

describe("Karachi days", () => {
  test("start at midnight Karachi, which is 19:00 the day before in UTC", () => {
    expect(karachiStart("2026-12-24").toISOString()).toBe("2026-12-23T19:00:00.000Z");
  });

  test("put late Karachi evening on the right date", () => {
    // 23:30 in Karachi on the 24th is 18:30 UTC on the same day.
    expect(karachiDay(new Date("2026-12-24T18:30:00Z"))).toBe("2026-12-24");
    // 00:30 in Karachi on the 25th is 19:30 UTC on the 24th: a new day in the shop.
    expect(karachiDay(new Date("2026-12-24T19:30:00Z"))).toBe("2026-12-25");
  });
});

describe("the date filter", () => {
  const now = new Date("2026-12-24T10:00:00Z");

  test("today is one day, both ends the same", () => {
    expect(rangeDays("today", now)).toEqual({ from: "2026-12-24", to: "2026-12-24" });
  });

  test("seven days means today and the six before it", () => {
    expect(rangeDays("7d", now)).toEqual({ from: "2026-12-18", to: "2026-12-24" });
    expect(rangeDays("30d", now)).toEqual({ from: "2026-11-25", to: "2026-12-24" });
  });

  test("a custom range keeps the days it was given", () => {
    expect(rangeDays("custom", now, { from: "2026-12-01", to: "2026-12-05" })).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    // With nothing to go on it falls back to today rather than showing everything.
    expect(rangeDays("custom", now)).toEqual({ from: "2026-12-24", to: "2026-12-24" });
  });

  test("asks the API for whole days, to the end of the last one", () => {
    expect(rangeInstants({ from: "2026-12-24", to: "2026-12-24" })).toEqual({
      fromIso: "2026-12-23T19:00:00.000Z",
      toIso: "2026-12-24T19:00:00.000Z",
    });
  });

  test("is read from the web address, and a made-up range falls back to today", () => {
    expect(readRange(new URLSearchParams("range=7d"), now).key).toBe("7d");
    expect(readRange(new URLSearchParams("range=all-time"), now).key).toBe("today");
    expect(readRange(new URLSearchParams(""), now).range).toEqual({ from: "2026-12-24", to: "2026-12-24" });
    expect(readRange(new URLSearchParams("range=custom&from=2026-12-01&to=2026-12-02"), now).range).toEqual({ from: "2026-12-01", to: "2026-12-02" });
  });

  test("knows which range names are real", () => {
    expect(isRangeKey("30d")).toBe(true);
    expect(isRangeKey("yesterday")).toBe(false);
    expect(isRangeKey(null)).toBe(false);
  });
});
