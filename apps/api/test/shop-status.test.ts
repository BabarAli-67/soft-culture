import { describe, expect, test } from "vitest";
import { type ShopSchedule, shopStatus } from "../src/modules/shop/shop-status.js";

const daily = (opensAt: string, closesAt: string) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensAt, closesAt }));
/** A moment on the clock in Karachi. 22 December 2026 is a Tuesday. */
const pk = (time: string) => new Date(`${time.includes("T") ? time : `2026-12-22T${time}`}+05:00`);
const utc = (time: string) => pk(time).toISOString();

const status = (now: Date, changes: Partial<ShopSchedule> = {}) =>
  shopStatus({ timezone: "Asia/Karachi", hours: daily("08:00", "23:00"), override: null, closures: [], ...changes }, now);

describe("AC-2.2-2 weekly hours", () => {
  test("08:00–23:00 is open at 22:59:59 and closed at 23:00:00", () => {
    expect(status(pk("22:59:59"))).toEqual({ isOpen: true, reason: "HOURS", opensAt: utc("08:00:00"), closesAt: utc("23:00:00") });
    expect(status(pk("23:00:00"))).toEqual({ isOpen: false, reason: "HOURS", nextOpenAt: utc("2026-12-23T08:00:00") });
    expect(status(pk("07:59:59")).isOpen).toBe(false);
    expect(status(pk("08:00:00")).isOpen).toBe(true);
  });

  test("22:00–02:00 is open at 01:30, from the evening before", () => {
    const night = { hours: daily("22:00", "02:00") };
    expect(status(pk("01:30:00"), night)).toMatchObject({
      isOpen: true,
      opensAt: utc("2026-12-21T22:00:00"),
      closesAt: utc("2026-12-22T02:00:00"),
    });
    expect(status(pk("02:00:00"), night)).toMatchObject({ isOpen: false, nextOpenAt: utc("22:00:00") });
  });

  test("only the day a shift starts on counts: Saturday night runs into Sunday, but not Monday", () => {
    const saturday = { hours: [{ weekday: 6, opensAt: "22:00", closesAt: "02:00" }] };
    expect(status(pk("2026-12-27T01:30:00"), saturday).isOpen).toBe(true);
    expect(status(pk("2026-12-28T01:30:00"), saturday)).toMatchObject({ isOpen: false, nextOpenAt: utc("2027-01-02T22:00:00") });
  });

  test("a break in the day closes the shop in between", () => {
    const split = { hours: [...daily("08:00", "12:00"), ...daily("14:00", "23:00")] };
    expect(status(pk("11:00:00"), split)).toMatchObject({ isOpen: true, closesAt: utc("12:00:00") });
    expect(status(pk("13:00:00"), split)).toMatchObject({ isOpen: false, nextOpenAt: utc("14:00:00") });
  });

  test("shifts that meet at midnight are one opening", () => {
    const weekend = {
      hours: [
        { weekday: 6, opensAt: "08:00", closesAt: "00:00" },
        { weekday: 7, opensAt: "00:00", closesAt: "20:00" },
      ],
    };
    const opening = { isOpen: true, opensAt: utc("2026-12-26T08:00:00"), closesAt: utc("2026-12-27T20:00:00") };
    expect(status(pk("2026-12-26T23:30:00"), weekend)).toMatchObject(opening);
    expect(status(pk("2026-12-27T00:30:00"), weekend)).toMatchObject(opening);
  });

  test("a shop that never closes has no closing time, and one without hours no opening time", () => {
    expect(status(pk("03:00:00"), { hours: daily("00:00", "00:00") })).toEqual({ isOpen: true, reason: "HOURS" });
    expect(status(pk("12:00:00"), { hours: [] })).toEqual({ isOpen: false, reason: "HOURS" });
  });
});

describe("AC-2.2-3 the manual switch", () => {
  const off = (until: Date | null) => ({ override: { isOpen: false, until } });
  const on = (until: Date | null) => ({ override: { isOpen: true, until } });

  test("Off closes the shop during opening hours", () => {
    expect(status(pk("12:00:00"), off(null))).toEqual({ isOpen: false, reason: "OVERRIDE" });
  });

  test("Off with an end says when the shop really opens again", () => {
    expect(status(pk("12:00:00"), off(pk("17:00:00")))).toEqual({ isOpen: false, reason: "OVERRIDE", nextOpenAt: utc("17:00:00") });
    const overnight = off(pk("2026-12-23T03:00:00"));
    expect(status(pk("12:00:00"), overnight)).toMatchObject({ nextOpenAt: utc("2026-12-23T08:00:00") });
    const month = off(pk("2027-01-25T03:00:00"));
    expect(status(pk("12:00:00"), month)).toMatchObject({ nextOpenAt: utc("2027-01-25T08:00:00") });
  });

  test("On opens it outside the hours, until the later of the two", () => {
    expect(status(pk("03:00:00"), on(null))).toEqual({ isOpen: true, reason: "OVERRIDE" });
    expect(status(pk("03:00:00"), on(pk("05:00:00")))).toEqual({ isOpen: true, reason: "OVERRIDE", closesAt: utc("05:00:00") });
    expect(status(pk("03:00:00"), on(pk("12:00:00")))).toMatchObject({ closesAt: utc("23:00:00") });
  });

  test("stops counting at the moment it ends", () => {
    expect(status(pk("17:00:00"), off(pk("17:00:00")))).toMatchObject({ isOpen: true, reason: "HOURS" });
    expect(status(pk("16:59:59"), off(pk("17:00:00")))).toMatchObject({ isOpen: false, reason: "OVERRIDE" });
  });

  test("an end far in the future counts as none", () => {
    expect(status(pk("12:00:00"), off(pk("2030-01-01T03:00:00")))).toEqual({ isOpen: false, reason: "OVERRIDE" });
  });
});

describe("holidays", () => {
  const eve = { closures: [{ startsAt: pk("20:00:00"), endsAt: pk("2026-12-23T12:00:00") }] };

  test("a closure across midnight closes both days and names the real next opening", () => {
    expect(status(pk("19:00:00"), eve)).toMatchObject({ isOpen: true, reason: "HOURS", closesAt: utc("20:00:00") });
    for (const time of ["20:00:00", "2026-12-23T00:00:00", "2026-12-23T11:59:59"]) {
      expect(status(pk(time), eve), time).toEqual({ isOpen: false, reason: "HOLIDAY", nextOpenAt: utc("2026-12-23T12:00:00") });
    }
    expect(status(pk("2026-12-23T12:00:00"), eve)).toMatchObject({ isOpen: true, reason: "HOURS" });
  });

  test("closes a shop that otherwise never closes", () => {
    const always = { ...eve, hours: daily("00:00", "00:00") };
    expect(status(pk("21:00:00"), always)).toEqual({ isOpen: false, reason: "HOLIDAY", nextOpenAt: utc("2026-12-23T12:00:00") });
    expect(status(pk("19:00:00"), always)).toEqual({ isOpen: true, reason: "HOURS", closesAt: utc("20:00:00") });
  });

  test("the manual switch beats a holiday", () => {
    expect(status(pk("21:00:00"), { ...eve, override: { isOpen: true, until: null } })).toMatchObject({ isOpen: true, reason: "OVERRIDE" });
  });
});

test("clock changes in other timezones are respected", () => {
  // New York moves from UTC-5 to UTC-4 at 02:00 on 14 March 2027, shortly before this shop opens.
  const newYork = { timezone: "America/New_York", hours: daily("05:00", "20:00") };
  expect(status(new Date("2027-03-13T15:00:00Z"), newYork)).toMatchObject({ opensAt: "2027-03-13T10:00:00.000Z" });
  expect(status(new Date("2027-03-14T15:00:00Z"), newYork)).toMatchObject({ opensAt: "2027-03-14T09:00:00.000Z", closesAt: "2027-03-15T00:00:00.000Z" });
});
