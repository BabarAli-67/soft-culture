/**
 * The date filter. The shop's day runs on Karachi time, so "today" means the
 * Karachi day, whatever time zone the laptop is set to. Pakistan has kept a
 * single offset of +05:00 with no summer time since 2009.
 */

export const RANGES = ["today", "7d", "30d", "all", "custom"] as const;
export type RangeKey = (typeof RANGES)[number];

export const RANGE_LABELS: Record<RangeKey, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
  custom: "Custom",
};

const KARACHI_OFFSET_MINUTES = 5 * 60;
const DAY = 24 * 60 * 60_000;

export const isRangeKey = (value: string | null | undefined): value is RangeKey => RANGES.includes((value ?? "") as RangeKey);

/** The Karachi calendar date of an instant, as YYYY-MM-DD. */
export function karachiDay(at: Date): string {
  const shifted = new Date(at.getTime() + KARACHI_OFFSET_MINUTES * 60_000);
  return shifted.toISOString().slice(0, 10);
}

/** Midnight in Karachi at the start of a YYYY-MM-DD day, as an instant. */
export const karachiStart = (day: string): Date => new Date(`${day}T00:00:00+05:00`);

export interface DateRange {
  /** Both ends are Karachi days, and both are included. */
  from: string;
  to: string;
}

/** What a range means today. `custom` keeps whatever the URL already holds. */
export function rangeDays(key: RangeKey, now: Date, custom?: Partial<DateRange>): DateRange {
  const today = karachiDay(now);
  if (key === "today") return { from: today, to: today };
  if (key === "custom") return { from: custom?.from ?? today, to: custom?.to ?? today };
  // The day the shop opened its doors, as the API reckons it.
  if (key === "all") return { from: "2026-01-01", to: today };
  const days = key === "7d" ? 7 : 30;
  // Seven days means today and the six before it, not today plus seven.
  return { from: karachiDay(new Date(karachiStart(today).getTime() - (days - 1) * DAY)), to: today };
}

/** What the API is asked for: the whole first day to the end of the last. */
export function rangeInstants(range: DateRange): { fromIso: string; toIso: string } {
  return {
    fromIso: karachiStart(range.from).toISOString(),
    toIso: new Date(karachiStart(range.to).getTime() + DAY).toISOString(),
  };
}

/** Reads the filter out of the web address, falling back to today. */
export function readRange(params: URLSearchParams, now: Date): { key: RangeKey; range: DateRange } {
  const raw = params.get("range");
  const key: RangeKey = isRangeKey(raw) ? raw : "today";
  const custom = { from: params.get("from") ?? undefined, to: params.get("to") ?? undefined };
  const range = rangeDays(key, now, custom);
  // A custom range with its days the wrong way round is read as written, not swapped.
  return { key, range };
}
