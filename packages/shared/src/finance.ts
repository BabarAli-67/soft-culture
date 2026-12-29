/**
 * The money side of the business: the daily cash count, bills that come round again, when a
 * reminder becomes true, and what is left once everything is paid for.
 *
 * All of it is plain arithmetic over whole paisa and plain `YYYY-MM-DD` days,
 * so the panel and the server always reach the same figure. Nothing here reads
 * a clock or a database: the day is always passed in.
 */
import { daysBetween, shiftDay } from "./reporting.js";

/**
 * How many days lie between two days: a plain difference, minus for a day in
 * the past. `daysBetween` counts the days a stretch covers, both ends in, which
 * is the right answer for a report and one too many for a countdown.
 */
export function daysApart(from: string, to: string): number {
  return daysBetween(from, to) - 1;
}

/* --------------------------------------------------------- the cash count */

/** Counted less expected. A minus means money is missing from the till. */
export function cashDifference(expectedPaisa: number, countedPaisa: number): number {
  return countedPaisa - expectedPaisa;
}

/** A count that is off by anything at all has to say why. */
export function needsReason(differencePaisa: number): boolean {
  return differencePaisa !== 0;
}

/** The shortest reason worth keeping. Two letters is not a reason. */
export const LEAST_REASON = 3;

export function reasonProblem(differencePaisa: number, reason: string | null | undefined): string | null {
  const said = (reason ?? "").trim();
  if (!needsReason(differencePaisa)) return said.length > 0 && said.length < LEAST_REASON ? "TOO_SHORT" : null;
  if (said.length === 0) return "NEEDS_REASON";
  return said.length < LEAST_REASON ? "TOO_SHORT" : null;
}

export function reasonWords(problem: string): string {
  return problem === "NEEDS_REASON"
    ? "The till does not match, so say why before closing the day."
    : "Write a few words about why it does not match.";
}

/* -------------------------------------------------------------- the bills */

export const EXPENSE_CATEGORIES = ["RENT", "INVENTORY", "UTILITIES", "SALARIES", "OTHER"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const CATEGORY_WORDS: Record<ExpenseCategory, string> = {
  RENT: "Rent",
  INVENTORY: "Stock",
  UTILITIES: "Bills",
  SALARIES: "Wages",
  OTHER: "Something else",
};

export const EXPENSE_STATUSES = ["DRAFT", "DUE", "PAID", "OVERDUE"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const STATUS_WORDS: Record<ExpenseStatus, string> = {
  DRAFT: "A draft",
  DUE: "To pay",
  PAID: "Paid",
  OVERDUE: "Late",
};

/**
 * What a bill's status really is on a given day.
 *
 * Only the day moves a bill on by itself, and only in one direction: a bill to
 * pay whose day has gone is late. Paid stays paid however long ago it was, and
 * a draft stays a draft until somebody confirms it, even a back-dated one.
 */
export function statusOn(
  status: ExpenseStatus,
  dueOn: string | null,
  today: string,
): ExpenseStatus {
  if (status === "PAID" || status === "DRAFT") return status;
  if (dueOn === null) return status;
  return daysApart(dueOn, today) >= 1 ? "OVERDUE" : "DUE";
}

/* ---------------------------------------------------------- the reminders */

/** How many days ahead a bill starts asking to be paid. */
export const REMIND_AHEAD = 3;

export const REMINDER_KINDS = ["DUE_SOON", "OVERDUE"] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export interface Billed {
  dueOn: string | null;
  status: ExpenseStatus;
}

/**
 * Whether a bill should be reminded about today, and which way.
 *
 * Three days ahead it starts reminding; the day after its day it is late. A
 * draft is nobody's debt yet and a paid bill is nobody's worry, so neither
 * reminds. The day that made it true comes back with it, so the same reminder
 * is never written twice.
 */
export function reminderFor(bill: Billed, today: string): { kind: ReminderKind; onDay: string } | null {
  if (bill.dueOn === null || bill.status === "PAID" || bill.status === "DRAFT") return null;
  const late = daysApart(bill.dueOn, today);
  if (late >= 1) return { kind: "OVERDUE", onDay: shiftDay(bill.dueOn, 1) };
  const away = -late;
  return away <= REMIND_AHEAD ? { kind: "DUE_SOON", onDay: bill.dueOn } : null;
}

export function reminderWords(kind: ReminderKind, name: string, dueOn: string, rupees: string): string {
  return kind === "OVERDUE"
    ? `${name}, ${rupees}, was due on ${dueOn} and is still not paid.`
    : `${name}, ${rupees}, is due on ${dueOn}.`;
}

/* ------------------------------------------------- bills that come round */

export const EXPENSE_EVERY = ["WEEK", "MONTH"] as const;
export type ExpenseEvery = (typeof EXPENSE_EVERY)[number];

export interface Repeating {
  every: ExpenseEvery;
  /** 1 to 28 for a month, 1 (Monday) to 7 (Sunday) for a week. */
  dayOf: number;
  startsOn: string;
  endsOn: string | null;
}

/** A monthly bill on the 29th would skip February, so the day is kept to 28. */
export const LAST_MONTH_DAY = 28;

export function repeatingProblem(rule: Repeating): string | null {
  const most = rule.every === "MONTH" ? LAST_MONTH_DAY : 7;
  if (!Number.isInteger(rule.dayOf) || rule.dayOf < 1 || rule.dayOf > most) return "BAD_DAY";
  if (rule.endsOn !== null && daysApart(rule.startsOn, rule.endsOn) < 0) return "BACK_TO_FRONT";
  return null;
}

/** Which Monday-based weekday a day falls on: 1 is Monday, 7 is Sunday. */
export function weekdayOf(day: string): number {
  const at = new Date(`${day}T00:00:00Z`).getUTCDay();
  return at === 0 ? 7 : at;
}

/**
 * The period a day belongs to, named by that period's first day.
 *
 * A month's period is named by its first day, a week's by its Monday. Naming a
 * period rather than counting from the start is what lets the job run five
 * times and write one bill: the name is the same every time.
 */
export function periodOf(every: ExpenseEvery, day: string): string {
  if (every === "MONTH") return `${day.slice(0, 7)}-01`;
  return shiftDay(day, 1 - weekdayOf(day));
}

/** The day the bill for a period has to be paid by. */
export function dueOf(rule: Repeating, periodOn: string): string {
  if (rule.every === "MONTH") return `${periodOn.slice(0, 7)}-${String(rule.dayOf).padStart(2, "0")}`;
  return shiftDay(periodOn, rule.dayOf - 1);
}

/** The first day of the next period along. */
export function nextPeriod(every: ExpenseEvery, periodOn: string): string {
  if (every === "WEEK") return shiftDay(periodOn, 7);
  const year = Number(periodOn.slice(0, 4));
  const month = Number(periodOn.slice(5, 7));
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

/** At most this many periods are made in one sweep, so a stale rule cannot flood the list. */
export const MOST_PERIODS = 24;

/**
 * Every period of a rule that has arrived by today and is not yet written.
 *
 * A rule that started months ago catches up, oldest first, which is what a shop
 * coming back from a quiet spell needs. It stops at today: next month's rent is
 * nobody's bill yet.
 */
export function periodsDue(rule: Repeating, today: string): string[] {
  if (repeatingProblem(rule) !== null) return [];
  const periods: string[] = [];
  let at = periodOf(rule.every, rule.startsOn);
  const last = periodOf(rule.every, today);
  while (daysApart(at, last) >= 0 && periods.length < MOST_PERIODS) {
    const due = dueOf(rule, at);
    const started = daysApart(rule.startsOn, due) >= 0;
    const ended = rule.endsOn !== null && daysApart(rule.endsOn, due) > 0;
    // A bill is only made once its own period has begun, never ahead of time.
    if (started && !ended && daysApart(due, today) >= -REMIND_AHEAD) periods.push(at);
    at = nextPeriod(rule.every, at);
  }
  return periods;
}

/* ------------------------------------------------------------- the profit */

export interface ProfitParts {
  /** What came in on orders that earned money. */
  takingsPaisa: number;
  /** What those drinks cost to make, at the prices paid at the time. */
  costOfDrinksPaisa: number;
  /** Everything else paid out in the stretch. */
  expensesPaisa: number;
}

export interface Profit extends ProfitParts {
  /** Takings less what the drinks cost. What the counter itself makes. */
  grossPaisa: number;
  /** Gross less the bills. What is actually left.  */
  netPaisa: number;
  /** Net as a share of takings, to one decimal place. Null when nothing came in. */
  marginPercent: number | null;
}

export function profitOf(parts: ProfitParts): Profit {
  const grossPaisa = parts.takingsPaisa - parts.costOfDrinksPaisa;
  const netPaisa = grossPaisa - parts.expensesPaisa;
  const marginPercent =
    parts.takingsPaisa === 0 ? null : Math.round((netPaisa / parts.takingsPaisa) * 1000) / 10;
  return { ...parts, grossPaisa, netPaisa, marginPercent };
}
