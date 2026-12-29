/** One calendar day in the shop's own timezone, as a pair of instants. */
export interface DaySpan {
  /** Midnight at the start of that day, where the shop is. */
  start: Date;
  /** Midnight at the start of the next day, so the test is start <= t < end. */
  end: Date;
}

const DAY = 24 * 60 * 60 * 1_000;

/**
 * Turns a plain 2026-12-26 into the instants that day begins and ends at in
 * `timezone`. Pakistan keeps one offset all year, but this works the same where
 * clocks change, so a date filter never quietly covers 23 or 25 hours.
 */
export function dayRange(date: string, timezone: string): DaySpan {
  // Swedish dates are written like ISO ones: 2026-12-22 21:05:00.
  const format = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "medium" });
  const toLocal = (instant: number) => Date.parse(`${format.format(instant).replace(" ", "T")}Z`);
  const toInstant = (local: number) => {
    const guess = local - (toLocal(local) - local);
    return local - (toLocal(guess) - guess); // again, in case the offset changed in between
  };

  const midnight = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(midnight)) throw new RangeError(`${date} is not a date`);
  return { start: new Date(toInstant(midnight)), end: new Date(toInstant(midnight + DAY)) };
}
