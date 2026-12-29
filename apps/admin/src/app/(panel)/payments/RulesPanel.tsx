"use client";

import {
  CATEGORY_WORDS,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseEvery,
  type ExpenseRule,
  type ExpenseRuleList,
  LAST_MONTH_DAY,
} from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, words } from "@/lib/catalogue";
import { karachiDay } from "@/lib/dates";
import { useSession } from "@/lib/session";
import { money } from "../dashboard/Figures";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "the 5th of every month", "every Tuesday" — how the rule reads out loud. */
function whenWords(rule: Pick<ExpenseRule, "every" | "dayOf">): string {
  if (rule.every === "WEEK") return `every ${WEEKDAYS[rule.dayOf - 1] ?? "week"}`;
  const ending = rule.dayOf === 1 ? "st" : rule.dayOf === 2 ? "nd" : rule.dayOf === 3 ? "rd" : "th";
  return `the ${rule.dayOf}${ending} of every month`;
}

/**
 * Bills that come round again, such as the rent.
 *
 * A background sweep turns each of these into a real bill once its month or
 * week arrives, and writes exactly one however many times it runs.
 */
export function RulesPanel({ rules, saved }: { rules: ExpenseRule[]; saved: (next: ExpenseRuleList) => void }) {
  const { authAsk } = useSession();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    category: "RENT" as ExpenseCategory,
    amount: "",
    vendor: "",
    every: "MONTH" as ExpenseEvery,
    dayOf: 1,
    startsOn: karachiDay(new Date()),
  });

  const most = form.every === "MONTH" ? LAST_MONTH_DAY : 7;

  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      saved(
        await authAsk<ExpenseRuleList>("/admin/finance/rules", {
          method: "POST",
          body: {
            name: form.name.trim(),
            category: form.category,
            amountPaisa: paisaOf(form.amount || "0"),
            vendor: form.vendor.trim() === "" ? null : form.vendor.trim(),
            every: form.every,
            dayOf: Math.min(form.dayOf, most),
            startsOn: form.startsOn,
          },
        }),
      );
      setAdding(false);
      setForm((old) => ({ ...old, name: "", amount: "", vendor: "" }));
    } catch (error) {
      setProblem(words(error, "That rule could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const switchIt = async (rule: ExpenseRule) => {
    setBusy(true);
    setProblem(null);
    try {
      saved(await authAsk<ExpenseRuleList>(`/admin/finance/rules/${rule.id}/active`, { method: "PUT", body: { isActive: !rule.isActive } }));
    } catch (error) {
      setProblem(words(error, "That rule could not be switched."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="rules-heading" className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="rules-heading" className="text-sm font-medium">
          Bills that come round again
        </h2>
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding((old) => !old)}>
          {adding ? "Never mind" : "Add one"}
        </Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Each of these becomes a real bill on its own day, once a period, however often the sweep runs.
      </p>

      {adding ? (
        <div className="mt-4 grid gap-3 rounded-md border border-border p-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="rule-name">What to call it</Label>
            <Input id="rule-name" value={form.name} placeholder="Shop rent" onChange={(event) => setForm((old) => ({ ...old, name: event.target.value }))} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="rule-category">What it is for</Label>
            <select
              id="rule-category"
              value={form.category}
              onChange={(event) => setForm((old) => ({ ...old, category: event.target.value as ExpenseCategory }))}
              className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {EXPENSE_CATEGORIES.map((one) => (
                <option key={one} value={one}>
                  {CATEGORY_WORDS[one]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="rule-amount">How much, in rupees</Label>
            <Input id="rule-amount" inputMode="decimal" value={form.amount} onChange={(event) => setForm((old) => ({ ...old, amount: event.target.value }))} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="rule-every">How often</Label>
            <select
              id="rule-every"
              value={form.every}
              onChange={(event) => setForm((old) => ({ ...old, every: event.target.value as ExpenseEvery, dayOf: 1 }))}
              className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="MONTH">Every month</option>
              <option value="WEEK">Every week</option>
            </select>
          </div>
          <div>
            <Label htmlFor="rule-day">{form.every === "MONTH" ? "Which day of the month" : "Which day of the week"}</Label>
            <select
              id="rule-day"
              value={form.dayOf}
              onChange={(event) => setForm((old) => ({ ...old, dayOf: Number(event.target.value) }))}
              className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {Array.from({ length: most }, (_, at) => at + 1).map((day) => (
                <option key={day} value={day}>
                  {form.every === "MONTH" ? day : (WEEKDAYS[day - 1] ?? day)}
                </option>
              ))}
            </select>
            {form.every === "MONTH" ? (
              <p className="mt-1 text-xs text-muted-foreground">Up to the 28th, so it falls in every month.</p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="rule-starts">Starting from</Label>
            <Input id="rule-starts" type="date" value={form.startsOn} onChange={(event) => setForm((old) => ({ ...old, startsOn: event.target.value }))} className="mt-1" />
          </div>
          <div className="sm:col-span-3">
            <Button type="button" onClick={() => void add()} disabled={busy || form.name.trim() === "" || paisaOf(form.amount || "0") <= 0}>
              {busy ? "Saving…" : "Save the rule"}
            </Button>
          </div>
        </div>
      ) : null}

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      {rules.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Nothing comes round again yet.</p>
      ) : (
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="py-2 font-medium">What</th>
              <th className="py-2 font-medium">How much</th>
              <th className="py-2 font-medium">When</th>
              <th className="py-2 font-medium">Last made</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {rules.map((rule) => (
              <tr key={rule.id} className="border-t border-border">
                <td className="py-2">
                  {rule.name}
                  <span className="block text-xs text-muted-foreground">
                    {CATEGORY_WORDS[rule.category]}
                    {rule.vendor === null ? "" : ` · ${rule.vendor}`}
                    {rule.isActive ? "" : " · switched off"}
                  </span>
                </td>
                <td className="py-2 tabular-nums">{money(rule.amountPaisa)}</td>
                <td className="py-2">{whenWords(rule)}</td>
                <td className="py-2">{rule.lastMadeOn ?? "—"}</td>
                <td className="py-2 text-right">
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void switchIt(rule)}>
                    {rule.isActive ? "Switch off" : "Switch on"}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
