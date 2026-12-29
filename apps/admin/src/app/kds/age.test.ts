import type { KdsTicket } from "@sc/shared";
import { describe, expect, test } from "vitest";
import { ageOf, clockFace } from "./age";

const PLACED = "2026-12-23T07:00:00.000Z";
const at = (minutes: number) => Date.parse(PLACED) + minutes * 60_000;

const ticket = (over: Partial<KdsTicket> = {}): KdsTicket => ({
  code: "SC-7KQ2MX",
  type: "PICKUP",
  status: "PLACED",
  placedAt: PLACED,
  startedAt: null,
  items: [],
  notes: null,
  totalPaisa: 1_000,
  version: 1,
  scheduledFor: null,
  later: false,
  ...over,
});

describe("how old a ticket looks", () => {
  test("is fine before the target", () => {
    expect(ageOf(ticket(), at(11), 12)).toEqual({ minutes: 11, tone: "fresh" });
  });

  test("turns amber at the target", () => {
    expect(ageOf(ticket(), at(12), 12).tone).toBe("late");
  });

  test("turns red at half as long again", () => {
    expect(ageOf(ticket(), at(17), 12).tone).toBe("late");
    expect(ageOf(ticket(), at(18), 12).tone).toBe("very-late");
  });

  test("a ticket being made is timed from when it was started", () => {
    const started = ticket({ status: "PREPARING", startedAt: new Date(at(10)).toISOString() });
    expect(ageOf(started, at(13), 12)).toEqual({ minutes: 3, tone: "fresh" });
  });

  test("a clock that disagrees never shows a ticket from the future", () => {
    expect(ageOf(ticket(), at(-5), 12).minutes).toBe(0);
  });

  test("reads as minutes and seconds", () => {
    expect(clockFace(PLACED, at(0) + 5_000)).toBe("0:05");
    expect(clockFace(PLACED, at(12) + 7_000)).toBe("12:07");
  });
});
