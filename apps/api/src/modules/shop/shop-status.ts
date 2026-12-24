import type { ShopStatusResponse } from "@sc/shared";

const DAY = 86_400_000;
const MINUTE = 60_000;
/** An override or closure ending later than this counts as having no end. */
const HORIZON = 366 * DAY;

export interface ShopSchedule {
  /** A tz database name, such as Asia/Karachi. */
  timezone: string;
  /**
   * Weekly hours, with 1 as Monday and times as "HH:MM" on the local clock. If
   * `closesAt` is not after `opensAt`, it is on the next day; equal means 24 hours.
   */
  hours: readonly { weekday: number; opensAt: string; closesAt: string }[];
  /** The manual switch. It beats everything else until `until`. */
  override: { isOpen: boolean; until: Date | null } | null;
  /** Holidays. They beat the weekly hours. */
  closures: readonly { startsAt: Date; endsAt: Date }[];
}

/** From `start` up to, but not including, `end`. Infinite when there is no such moment. */
interface Span {
  start: number;
  end: number;
}

const contains = (span: Span, at: number) => span.start <= at && at < span.end;

/** Sorts the spans and joins those that touch or overlap. */
function join(spans: readonly Span[]): Span[] {
  const joined: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else joined.push({ ...span });
  }
  return joined;
}

const cut = (spans: readonly Span[], gap: Span): Span[] =>
  spans
    .flatMap(({ start, end }) => [
      { start, end: Math.min(end, gap.start) },
      { start: Math.max(start, gap.end), end },
    ])
    .filter(({ start, end }) => start < end);

function minutesOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** Every opening in the weekly hours whose local day falls between two instants. */
function weeklyOpenings({ hours, timezone }: ShopSchedule, from: number, to: number): Span[] {
  // Swedish dates are written like ISO ones: 2026-12-22 21:05:00.
  const format = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "medium" });
  /** What the local clock shows, kept as if it were UTC so that days are easy to count. */
  const toLocal = (instant: number) => Date.parse(`${format.format(instant).replace(" ", "T")}Z`);
  const toInstant = (local: number) => {
    const guess = local - (toLocal(local) - local);
    return local - (toLocal(guess) - guess); // again, in case the offset changed in between
  };

  const openings: Span[] = [];
  const firstDay = Math.floor(toLocal(from) / DAY) * DAY;
  for (let day = firstDay; day <= toLocal(to); day += DAY) {
    const weekday = new Date(day).getUTCDay() || 7;
    for (const row of hours.filter((candidate) => candidate.weekday === weekday)) {
      const opens = minutesOf(row.opensAt);
      const closes = minutesOf(row.closesAt);
      openings.push({
        start: toInstant(day + opens * MINUTE),
        end: toInstant(day + closes * MINUTE + (closes <= opens ? DAY : 0)),
      });
    }
  }
  return openings;
}

/** Whether the shop is open at `now`, why, and when that changes. */
export function shopStatus(schedule: ShopSchedule, now: Date): Omit<ShopStatusResponse, "busyEtaMinutes"> {
  const at = now.getTime();
  const finite = (time: number) => (time > at + HORIZON ? Infinity : time);

  const { override } = schedule;
  const overrideEnd = finite(override?.until?.getTime() ?? Infinity);
  const activeOverride = override && at < overrideEnd ? override : null;
  const closures = schedule.closures.map(({ startsAt, endsAt }) => ({ start: startsAt.getTime(), end: finite(endsAt.getTime()) }));

  // Look a week past the last interruption, so the next opening is always found.
  const ends = [overrideEnd, ...closures.map(({ end }) => end)].filter(Number.isFinite);
  let open = join(weeklyOpenings(schedule, at - 7 * DAY, Math.max(at, ...ends) + 8 * DAY))
    // Open for a whole week without a break means it never closes.
    .map((span) => (span.end - span.start >= 7 * DAY ? { start: -Infinity, end: Infinity } : span));
  for (const closure of closures) open = cut(open, closure);
  if (activeOverride) {
    const span = { start: -Infinity, end: overrideEnd };
    open = activeOverride.isOpen ? join([...open, span]) : cut(open, span);
  }

  const current = open.find((span) => contains(span, at));
  const next = open.find((span) => span.start > at);
  const iso = (time?: number) => (time !== undefined && Number.isFinite(time) ? new Date(time).toISOString() : undefined);
  return {
    isOpen: current !== undefined,
    reason: activeOverride ? "OVERRIDE" : closures.some((closure) => contains(closure, at)) ? "HOLIDAY" : "HOURS",
    opensAt: iso(current?.start),
    closesAt: iso(current?.end),
    nextOpenAt: current ? undefined : iso(next?.start),
  };
}
