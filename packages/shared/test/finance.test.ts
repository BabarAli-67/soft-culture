import { describe, expect, it } from "vitest";
import {
  cashDifference,
  dueOf,
  needsReason,
  nextPeriod,
  periodOf,
  periodsDue,
  profitOf,
  reasonProblem,
  reminderFor,
  repeatingProblem,
  statusOn,
  weekdayOf,
} from "../src/finance.js";

describe("the cash count", () => {
  it("is minus when money is missing", () => {
    expect(cashDifference(10_000, 9_500)).toBe(-500);
  });

  it("is plus when there is more in the till than there should be", () => {
    expect(cashDifference(10_000, 10_250)).toBe(250);
  });

  it("asks for no reason when it matches exactly", () => {
    expect(needsReason(0)).toBe(false);
    expect(reasonProblem(0, null)).toBeNull();
  });

  it("insists on a reason for any difference at all, however small", () => {
    expect(needsReason(1)).toBe(true);
    expect(reasonProblem(-500, null)).toBe("NEEDS_REASON");
    expect(reasonProblem(-500, "   ")).toBe("NEEDS_REASON");
  });

  it("refuses a reason too short to mean anything", () => {
    expect(reasonProblem(-500, "ok")).toBe("TOO_SHORT");
    expect(reasonProblem(-500, "a rider took change")).toBeNull();
  });
});

describe("what a bill's status really is", () => {
  it("leaves a paid bill alone, however long ago", () => {
    expect(statusOn("PAID", "2026-01-01", "2026-12-28")).toBe("PAID");
  });

  it("leaves a draft alone, even a back-dated one", () => {
    expect(statusOn("DRAFT", "2026-01-01", "2026-12-28")).toBe("DRAFT");
  });

  it("is still to pay on its own day", () => {
    expect(statusOn("DUE", "2026-12-28", "2026-12-28")).toBe("DUE");
  });

  it("is late the day after — AC-5.1-2", () => {
    expect(statusOn("DUE", "2026-12-28", "2026-12-29")).toBe("OVERDUE");
  });

  it("goes back to being due if the day is corrected forwards", () => {
    expect(statusOn("OVERDUE", "2026-12-31", "2026-12-28")).toBe("DUE");
  });
});

describe("when a reminder becomes true", () => {
  const due = { dueOn: "2026-12-28", status: "DUE" } as const;

  it("says nothing four days out", () => {
    expect(reminderFor(due, "2026-12-24")).toBeNull();
  });

  it("reminds exactly three days before — AC-5.1-2", () => {
    expect(reminderFor(due, "2026-12-25")).toEqual({ kind: "DUE_SOON", onDay: "2026-12-28" });
  });

  it("keeps reminding on the day itself", () => {
    expect(reminderFor(due, "2026-12-28")).toEqual({ kind: "DUE_SOON", onDay: "2026-12-28" });
  });

  it("turns into a late warning the day after — AC-5.1-2", () => {
    expect(reminderFor(due, "2026-12-29")).toEqual({ kind: "OVERDUE", onDay: "2026-12-29" });
  });

  it("keeps the same late day a week on, so it is written once", () => {
    expect(reminderFor(due, "2027-01-05")).toEqual({ kind: "OVERDUE", onDay: "2026-12-29" });
  });

  it("says nothing about a bill already paid, or still a draft, or with no day", () => {
    expect(reminderFor({ dueOn: "2026-12-28", status: "PAID" }, "2026-12-29")).toBeNull();
    expect(reminderFor({ dueOn: "2026-12-28", status: "DRAFT" }, "2026-12-29")).toBeNull();
    expect(reminderFor({ dueOn: null, status: "DUE" }, "2026-12-29")).toBeNull();
  });
});

describe("bills that come round again", () => {
  const rent = { every: "MONTH", dayOf: 5, startsOn: "2026-10-01", endsOn: null } as const;

  it("knows which weekday a day is, counting Monday first", () => {
    expect(weekdayOf("2026-12-28")).toBe(1);
    expect(weekdayOf("2026-12-27")).toBe(7);
  });

  it("names a month's period by its first day and a week's by its Monday", () => {
    expect(periodOf("MONTH", "2026-12-28")).toBe("2026-12-01");
    expect(periodOf("WEEK", "2026-12-31")).toBe("2026-12-28");
  });

  it("steps to the next period, over the turn of the year", () => {
    expect(nextPeriod("MONTH", "2026-12-01")).toBe("2027-01-01");
    expect(nextPeriod("WEEK", "2026-12-28")).toBe("2027-01-04");
  });

  it("works out the day each period's bill falls due", () => {
    expect(dueOf(rent, "2026-11-01")).toBe("2026-11-05");
    expect(dueOf({ ...rent, every: "WEEK", dayOf: 3 }, "2026-12-28")).toBe("2026-12-30");
  });

  it("refuses a monthly day that some months do not have", () => {
    expect(repeatingProblem({ ...rent, dayOf: 31 })).toBe("BAD_DAY");
    expect(repeatingProblem({ ...rent, dayOf: 28 })).toBeNull();
  });

  it("refuses a week day above seven, and an end before the start", () => {
    expect(repeatingProblem({ ...rent, every: "WEEK", dayOf: 8 })).toBe("BAD_DAY");
    expect(repeatingProblem({ ...rent, endsOn: "2026-09-01" })).toBe("BACK_TO_FRONT");
  });

  it("names every month that has come round, oldest first", () => {
    expect(periodsDue(rent, "2026-12-28")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
  });

  it("names the same months however many times it is asked — AC-5.1-1", () => {
    const runs = [1, 2, 3, 4, 5].map(() => periodsDue(rent, "2026-12-28"));
    for (const run of runs) expect(run).toEqual(runs[0]);
  });

  it("does not run ahead: next month's rent is nobody's bill yet", () => {
    expect(periodsDue(rent, "2026-12-04")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(periodsDue(rent, "2026-12-04")).not.toContain("2027-01-01");
  });

  it("stops at the day the rule ends", () => {
    expect(periodsDue({ ...rent, endsOn: "2026-11-30" }, "2026-12-28")).toEqual([
      "2026-10-01",
      "2026-11-01",
    ]);
  });

  it("skips a first period whose day had already gone when the rule began", () => {
    expect(periodsDue({ ...rent, startsOn: "2026-10-09" }, "2026-11-30")).toEqual(["2026-11-01"]);
  });

  it("will not flood the list from a rule left behind for years", () => {
    expect(periodsDue({ ...rent, startsOn: "2020-01-01" }, "2026-12-28")).toHaveLength(24);
  });
});

describe("what is left at the end", () => {
  it("takes the drinks off first, then the bills — AC-5.1-3", () => {
    const profit = profitOf({ takingsPaisa: 500_000, costOfDrinksPaisa: 150_000, expensesPaisa: 200_000 });
    expect(profit.grossPaisa).toBe(350_000);
    expect(profit.netPaisa).toBe(150_000);
    expect(profit.marginPercent).toBe(30);
  });

  it("can come out a minus, and says so", () => {
    const profit = profitOf({ takingsPaisa: 100_000, costOfDrinksPaisa: 40_000, expensesPaisa: 200_000 });
    expect(profit.netPaisa).toBe(-140_000);
    expect(profit.marginPercent).toBe(-140);
  });

  it("has no margin to give when nothing came in", () => {
    expect(profitOf({ takingsPaisa: 0, costOfDrinksPaisa: 0, expensesPaisa: 50_000 }).marginPercent).toBeNull();
  });

  it("rounds the margin to one decimal place", () => {
    expect(profitOf({ takingsPaisa: 300_000, costOfDrinksPaisa: 100_000, expensesPaisa: 100_000 }).marginPercent).toBe(33.3);
  });
});
