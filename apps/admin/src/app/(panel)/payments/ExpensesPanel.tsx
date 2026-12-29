"use client";

import {
  CATEGORY_WORDS,
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type ExpenseList,
  type ExpenseStatus,
  STATUS_WORDS,
} from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, words } from "@/lib/catalogue";
import { karachiDay } from "@/lib/dates";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { money } from "../dashboard/Figures";

const TONE: Record<ExpenseStatus, string> = {
  DRAFT: "bg-muted text-muted-foreground",
  DUE: "bg-amber-100 text-amber-900",
  PAID: "bg-emerald-100 text-emerald-900",
  OVERDUE: "bg-destructive/15 text-destructive",
};

const FILTERS = [
  { key: "", label: "Everything" },
  { key: "OVERDUE", label: "Late" },
  { key: "DUE", label: "To pay" },
  { key: "DRAFT", label: "Stock drafts" },
  { key: "PAID", label: "Paid" },
] as const;

/** What is going out: rent, stock, bills, wages and the rest. */
export function ExpensesPanel({ reload }: { reload: () => void }) {
  const { authAsk } = useSession();
  const [filter, setFilter] = useState<string>("");
  const [list, setList] = useState<ExpenseList | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = karachiDay(new Date());

  const [form, setForm] = useState({
    category: "UTILITIES" as ExpenseCategory,
    amount: "",
    vendor: "",
    note: "",
    incurredOn: today,
    dueOn: today,
    receiptUrl: "",
  });

  const look = async (next = filter) => {
    setLoading(true);
    setProblem(null);
    try {
      setList(await authAsk<ExpenseList>(`/admin/finance/expenses${next === "" ? "" : `?status=${next}`}`));
    } catch (error) {
      setProblem(words(error, "The bills could not be read."));
    } finally {
      setLoading(false);
    }
  };

  // Read once when the panel first appears, and again whenever the filter moves.
  const [asked, setAsked] = useState<string | null>(null);
  if (asked !== filter) {
    setAsked(filter);
    void look(filter);
  }

  const act = async (path: string, body: unknown = {}) => {
    setBusy(true);
    setProblem(null);
    try {
      await authAsk<Expense>(path, { method: "POST", body });
      await look();
      reload();
    } catch (error) {
      setProblem(words(error, "That did not work."));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    await act("/admin/finance/expenses", {
      category: form.category,
      amountPaisa: paisaOf(form.amount || "0"),
      vendor: form.vendor.trim() === "" ? null : form.vendor.trim(),
      note: form.note.trim() === "" ? null : form.note.trim(),
      incurredOn: form.incurredOn,
      dueOn: form.dueOn === "" ? null : form.dueOn,
      receiptUrl: form.receiptUrl.trim() === "" ? null : form.receiptUrl.trim(),
    });
    setAdding(false);
    setForm((old) => ({ ...old, amount: "", vendor: "", note: "", receiptUrl: "" }));
  };

  return (
    <section aria-labelledby="expenses-heading" className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="expenses-heading" className="text-sm font-medium">
          What is going out
        </h2>
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding((old) => !old)}>
          {adding ? "Never mind" : "Write one down"}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {FILTERS.map((one) => (
          <button
            key={one.key}
            type="button"
            onClick={() => setFilter(one.key)}
            className={cn(
              "rounded-md px-3 py-1 text-xs",
              filter === one.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            {one.label}
          </button>
        ))}
      </div>

      {adding ? (
        <div className="mt-4 grid gap-3 rounded-md border border-border p-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="category">What it is for</Label>
            <select
              id="category"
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
            <Label htmlFor="amount">How much, in rupees</Label>
            <Input
              id="amount"
              inputMode="decimal"
              value={form.amount}
              onChange={(event) => setForm((old) => ({ ...old, amount: event.target.value }))}
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="vendor">Who to</Label>
            <Input
              id="vendor"
              value={form.vendor}
              onChange={(event) => setForm((old) => ({ ...old, vendor: event.target.value }))}
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="incurred">The day it was spent</Label>
            <Input
              id="incurred"
              type="date"
              value={form.incurredOn}
              onChange={(event) => setForm((old) => ({ ...old, incurredOn: event.target.value }))}
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="due">The day to pay by</Label>
            <Input
              id="due"
              type="date"
              value={form.dueOn}
              onChange={(event) => setForm((old) => ({ ...old, dueOn: event.target.value }))}
              className="mt-1"
            />
            <p className="mt-1 text-xs text-muted-foreground">Leave it empty for money already spent.</p>
          </div>
          <div>
            <Label htmlFor="receipt">A photo of the bill</Label>
            <Input
              id="receipt"
              value={form.receiptUrl}
              placeholder="https://…"
              onChange={(event) => setForm((old) => ({ ...old, receiptUrl: event.target.value }))}
              className="mt-1"
            />
          </div>
          <div className="sm:col-span-3">
            <Button type="button" onClick={() => void add()} disabled={busy || paisaOf(form.amount || "0") <= 0}>
              {busy ? "Saving…" : "Save it"}
            </Button>
          </div>
        </div>
      ) : null}

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      {list === null || list.expenses.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{loading ? "Reading them…" : "Nothing here."}</p>
      ) : (
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="py-2 font-medium">What for</th>
              <th className="py-2 font-medium">How much</th>
              <th className="py-2 font-medium">To pay by</th>
              <th className="py-2 font-medium">How it stands</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {list.expenses.map((one) => (
              <tr key={one.id} className="border-t border-border align-top">
                <td className="py-2">
                  {one.vendor ?? CATEGORY_WORDS[one.category]}
                  <span className="block text-xs text-muted-foreground">
                    {CATEGORY_WORDS[one.category]}
                    {one.ruleName === null ? "" : ` · ${one.ruleName}, every time`}
                    {one.fromRestock ? " · from a restock" : ""}
                  </span>
                </td>
                <td className="py-2 tabular-nums">{money(one.amountPaisa)}</td>
                <td className="py-2">{one.dueOn ?? "—"}</td>
                <td className="py-2">
                  <span className={cn("rounded-full px-2 py-0.5 text-xs", TONE[one.status])}>{STATUS_WORDS[one.status]}</span>
                  {one.paidOn === null ? null : <span className="block text-xs text-muted-foreground">on {one.paidOn}</span>}
                </td>
                <td className="py-2 text-right">
                  {one.receiptUrl === null ? null : (
                    <a href={one.receiptUrl} target="_blank" rel="noreferrer" className="mr-2 text-xs underline">
                      The bill
                    </a>
                  )}
                  {one.status === "DRAFT" ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void act(`/admin/finance/expenses/${one.id}/confirm`)}>
                      Confirm it
                    </Button>
                  ) : one.status === "PAID" ? null : (
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void act(`/admin/finance/expenses/${one.id}/paid`)}>
                      Mark paid
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
