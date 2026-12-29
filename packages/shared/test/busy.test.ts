import { busyEtaMinutes, rollingPrepMinutes, SENSIBLE_PREP_MINUTES } from "../src/busy.js";
import { describe, expect, test } from "vitest";

/** AC-4.4-4: the busy-time formula, on its own. */

const base = { openTickets: 0, averagePrepMinutes: 4, activeStations: 1, prepTargetMinutes: 12 };

describe("how long the kitchen says it will take", () => {
  test("an empty kitchen still promises the shop's own target", () => {
    expect(busyEtaMinutes(base)).toBe(12);
  });

  test("a queue longer than the target pushes the wait up", () => {
    // Five tickets, four minutes each, one person making them: twenty minutes.
    expect(busyEtaMinutes({ ...base, openTickets: 5 })).toBe(20);
  });

  test("a second person making drinks halves the wait", () => {
    expect(busyEtaMinutes({ ...base, openTickets: 10, activeStations: 2 })).toBe(20);
  });

  test("the target is a floor, never a ceiling", () => {
    expect(busyEtaMinutes({ ...base, openTickets: 1, averagePrepMinutes: 3 })).toBe(12);
    expect(busyEtaMinutes({ ...base, openTickets: 1, averagePrepMinutes: 3, prepTargetMinutes: 2 })).toBe(3);
  });

  test("rounds up, because a minute short is a complaint", () => {
    expect(busyEtaMinutes({ ...base, openTickets: 3, averagePrepMinutes: 4.5, prepTargetMinutes: 1 })).toBe(14);
  });

  test("nonsense in does not put nonsense on the website", () => {
    expect(busyEtaMinutes({ ...base, openTickets: -5 })).toBe(12);
    expect(busyEtaMinutes({ ...base, openTickets: 5, activeStations: 0 })).toBe(20);
    expect(busyEtaMinutes({ ...base, openTickets: 5, averagePrepMinutes: Number.NaN })).toBe(12);
    expect(busyEtaMinutes({ ...base, openTickets: 5, averagePrepMinutes: -3 })).toBe(12);
  });
});

describe("how long drinks have been taking lately", () => {
  test("averages the recent ones", () => {
    expect(rollingPrepMinutes([4, 6, 5], 12)).toBe(5);
  });

  test("falls back on the target when there is nothing to go on", () => {
    expect(rollingPrepMinutes([], 12)).toBe(12);
  });

  test("leaves out a ticket somebody forgot overnight, and clocks that disagree", () => {
    expect(rollingPrepMinutes([4, 6, SENSIBLE_PREP_MINUTES + 1, -2], 12)).toBe(5);
  });

  test("looks at the last twenty and no further", () => {
    const recent = [...Array.from({ length: 20 }, () => 2), ...Array.from({ length: 20 }, () => 100)];
    expect(rollingPrepMinutes(recent, 12)).toBe(2);
  });
});
