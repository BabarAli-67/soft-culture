/**
 * The date filter the dashboard runs on. Every figure on that screen is worked
 * out between two instants, and those instants are midnight where the shop is,
 * not where the browser is .
 */

/** A stretch of time: start included, end not, so days never overlap or gap. */
export interface Span {
  start: Date;
  end: Date;
}

export const RANGES = ["today", "7d", "30d", "all", "custom"] as const;
export type Range = (typeof RANGES)[number];

export const RANGE_WORDS: Record<Range, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
  custom: "Custom",
};

/** How far back a custom range may reach. A year and a leap day. */
export const MOST_DAYS = 366;

/** The day the shop opened its doors; anything "all time" starts here. */
export const FIRST_DAY = "2026-01-01";

const DAY = 24 * 60 * 60 * 1_000;

/**
 * The instant a plain date begins in `timezone`. Pakistan keeps one offset all
 * year, but this works the same where clocks change, so a filter never quietly
 * covers 23 or 25 hours.
 */
export function startOfDay(date: string, timezone: string): Date {
  // Swedish dates are written like ISO ones: 2026-12-22 21:05:00.
  const format = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "medium" });
  const toLocal = (instant: number) => Date.parse(`${format.format(instant).replace(" ", "T")}Z`);
  const toInstant = (local: number) => {
    const guess = local - (toLocal(local) - local);
    return local - (toLocal(guess) - guess); // again, in case the offset changed in between
  };
  const midnight = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(midnight)) throw new RangeError(`${date} is not a date`);
  return new Date(toInstant(midnight));
}

/** The plain date `now` falls on, where the shop is. */
export function dayOf(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short" }).format(now);
}

/** The day `days` before or after a plain date, still a plain date. */
export function shiftDay(date: string, days: number): string {
  const moved = new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY);
  return moved.toISOString().slice(0, 10);
}

/** How many whole days a pair of plain dates covers, both ends included. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
}

export interface RangeAsk {
  range: Range;
  /** Both are plain dates, both ends included. Only read when range is "custom". */
  from?: string;
  to?: string;
}

export type RangeProblem = "BACK_TO_FRONT" | "TOO_LONG" | "NEEDS_DATES";

export function rangeProblem(ask: RangeAsk): RangeProblem | null {
  if (ask.range !== "custom") return null;
  if (!ask.from || !ask.to) return "NEEDS_DATES";
  if (ask.to < ask.from) return "BACK_TO_FRONT";
  if (daysBetween(ask.from, ask.to) > MOST_DAYS) return "TOO_LONG";
  return null;
}

export function rangeReason(problem: RangeProblem): string {
  switch (problem) {
    case "NEEDS_DATES":
      return "A custom range needs a first and a last day.";
    case "BACK_TO_FRONT":
      return "The last day comes before the first one.";
    case "TOO_LONG":
      return `A range may cover at most ${MOST_DAYS} days.`;
  }
}

/** The first and last day a range covers, as plain dates in the shop's timezone. */
export function daysOf(ask: RangeAsk, now: Date, timezone: string): { from: string; to: string } {
  const today = dayOf(now, timezone);
  switch (ask.range) {
    case "today":
      return { from: today, to: today };
    case "7d":
      return { from: shiftDay(today, -6), to: today };
    case "30d":
      return { from: shiftDay(today, -29), to: today };
    case "all":
      return { from: FIRST_DAY, to: today };
    case "custom":
      return { from: ask.from ?? today, to: ask.to ?? today };
  }
}

/** The two instants a range runs between. The end is the midnight after its last day. */
export function spanOf(ask: RangeAsk, now: Date, timezone: string): Span {
  const { from, to } = daysOf(ask, now, timezone);
  return { start: startOfDay(from, timezone), end: startOfDay(shiftDay(to, 1), timezone) };
}

/**
 * The same stretch of days immediately before, for the "against last time"
 * figures. Counted in days rather than milliseconds, so a month compares with
 * a month and not with 30 times 24 hours.
 */
export function beforeOf(ask: RangeAsk, now: Date, timezone: string): Span {
  const { from, to } = daysOf(ask, now, timezone);
  const length = daysBetween(from, to);
  return { start: startOfDay(shiftDay(from, -length), timezone), end: startOfDay(from, timezone) };
}

/** How much a figure moved, as a percentage, rounded to one place. Null from nothing. */
export function changePercent(now: number, before: number): number | null {
  if (before === 0) return null;
  return Math.round(((now - before) / before) * 1_000) / 10;
}

/** Takings divided by orders, in whole paisa, rounded to the nearest. */
export function averageOrderPaisa(takingsPaisa: number, orders: number): number {
  return orders === 0 ? 0 : Math.round(takingsPaisa / orders);
}
