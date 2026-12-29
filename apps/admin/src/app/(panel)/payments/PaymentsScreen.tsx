"use client";

import type { CashUpList, ExpenseRuleList, ProfitView, ReconciliationList, ReminderList } from "@sc/shared";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useRead } from "@/lib/catalogue";
import { readRange } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { CashUpPanel } from "./CashUpPanel";
import { ExpensesPanel } from "./ExpensesPanel";
import { ProfitPanel } from "./ProfitPanel";
import { ReconcilePanel } from "./ReconcilePanel";
import { RemindersPanel } from "./RemindersPanel";
import { RulesPanel } from "./RulesPanel";

/** The filter in the address, turned into the API's own words for it. */
function query(params: URLSearchParams): string {
  const { key, range } = readRange(params, new Date());
  const ask = new URLSearchParams({ range: key });
  if (key === "custom") {
    ask.set("from", range.from);
    ask.set("to", range.to);
  }
  return ask.toString();
}

const TABS = [
  { key: "money", label: "Money in" },
  { key: "out", label: "Money out" },
  { key: "profit", label: "What is left" },
] as const;

/**
 * Everything to do with money: what came in and whether the till agreed, what
 * is going out, and what is left once both are counted.
 *
 * Three tabs rather than one long page, because the three are read at
 * different times: the till at close of day, the bills weekly, the profit
 * monthly.
 */
export function PaymentsScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("money");

  const cash = useRead<CashUpList>("/admin/finance/cash-ups", "The cash counts could not be read.");
  const imports = useRead<ReconciliationList>("/admin/finance/reconciliations", "The imports could not be read.");
  const rules = useRead<ExpenseRuleList>("/admin/finance/rules", "The repeating bills could not be read.");
  const reminders = useRead<ReminderList>("/admin/finance/reminders", "The reminders could not be read.");
  const profit = useRead<ProfitView>(`/admin/finance/profit?${query(new URLSearchParams(params))}`, "The profit could not be worked out.");

  const problem = cash.error ?? imports.error ?? rules.error ?? reminders.error ?? profit.error;

  return (
    <section>
      <header>
        <h1 className="text-3xl font-semibold">Payments and expenses</h1>
        <p className="mt-1 text-sm text-muted-foreground">What came in, what went out, and what is still to settle.</p>
      </header>

      {problem === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {problem}
        </p>
      )}

      {reminders.value === null ? null : (
        <div className="mt-6">
          <RemindersPanel list={reminders.value} saved={reminders.set} />
        </div>
      )}

      <div className="mt-6 flex gap-2" role="tablist" aria-label="The money screens">
        {TABS.map((one) => (
          <button
            key={one.key}
            type="button"
            role="tab"
            aria-selected={tab === one.key}
            onClick={() => setTab(one.key)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              tab === one.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            {one.label}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-6">
        {tab === "money" ? (
          <>
            {cash.value === null ? (
              <p className="text-sm text-muted-foreground">{cash.loading ? "Reading the till…" : "Nothing to show."}</p>
            ) : (
              <CashUpPanel days={cash.value.days} reload={cash.reload} />
            )}
            {imports.value === null ? null : <ReconcilePanel imports={imports.value.imports} reload={imports.reload} />}
          </>
        ) : null}

        {tab === "out" ? (
          <>
            <ExpensesPanel reload={reminders.reload} />
            {rules.value === null ? null : <RulesPanel rules={rules.value.rules} saved={rules.set} />}
          </>
        ) : null}

        {tab === "profit" ? (
          profit.value === null ? (
            <p className="text-sm text-muted-foreground">{profit.loading ? "Working it out…" : "Nothing to show."}</p>
          ) : (
            <ProfitPanel view={profit.value} />
          )
        ) : null}
      </div>
    </section>
  );
}
