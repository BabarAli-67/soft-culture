"use client";

import type { BaseUnit, StockList, StockMoveResult, StockRow } from "@sc/shared";
import { amountProblem, amountReason, UNIT_WORDS } from "@sc/shared";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, rupees, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

/** The three changes staff may make by hand. Sales move stock by themselves. */
type Kind = "restock" | "wastage" | "correction";

const TITLES: Record<Kind, string> = {
  restock: "Stock arriving",
  wastage: "Write off waste",
  correction: "Put the figure right",
};

const HELP: Record<Kind, string> = {
  restock: "What came in, and what this delivery cost. A draft expense is left for the books.",
  wastage: "Spilled, burnt or out of date. It comes off the shelf.",
  correction: "After a count. A minus takes stock off, a plus puts it on.",
};

interface Draft {
  amount: string;
  costRupees: string;
  vendor: string;
  note: string;
}

const empty: Draft = { amount: "", costRupees: "", vendor: "", note: "" };

/** What is on the shelves right now, and the ways to change it by hand. */
export function StockPanel({ stock, reload }: { stock: StockList | null; reload: () => void }) {
  const { authAsk, can } = useSession();
  const [open, setOpen] = useState<{ row: StockRow; kind: Kind } | null>(null);
  const [draft, setDraft] = useState<Draft>(empty);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const start = useCallback((row: StockRow, kind: Kind) => {
    setDraft({ ...empty, costRupees: kind === "restock" ? rupees(row.costPerUnitPaisa) : "" });
    setProblem(null);
    setSaid(null);
    setOpen({ row, kind });
  }, []);

  const save = useCallback(async () => {
    if (open === null) return;
    const { row, kind } = open;
    const amount = Number(draft.amount);
    setBusy(true);
    setProblem(null);
    try {
      const body: Record<string, unknown> = { materialId: row.materialId, unit: row.unit, amount };
      if (draft.note.trim() !== "" || kind !== "restock") body.note = draft.note.trim();
      if (kind === "restock") {
        body.unitCostPaisa = draft.costRupees.trim() === "" ? null : paisaOf(draft.costRupees);
        body.vendor = draft.vendor.trim() === "" ? null : draft.vendor.trim();
      }
      const answer = await authAsk<StockMoveResult>(`/admin/inventory/${kind}`, { method: "POST", body });
      setOpen(null);
      setSaid(
        `${row.name} is now ${answer.onHand} ${UNIT_WORDS[row.unit]}` +
          (answer.alert === "CLEARED" ? ", and the low-stock warning is cleared." : answer.alert === "RAISED" ? ", which is low enough to warn about." : "."),
      );
      reload();
    } catch (failure) {
      setProblem(words(failure, "That change could not be saved."));
    } finally {
      setBusy(false);
    }
  }, [authAsk, draft, open, reload]);

  const mayRestock = can("inventory.restock");
  const mayWaste = can("inventory.wastage");
  const mayCorrect = can("inventory.adjust");
  const rows = stock?.rows ?? [];

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">On the shelves</h2>
          <p className="mt-1 text-sm text-muted-foreground">Sales take stock off by themselves. These are the changes staff make by hand.</p>
        </div>
        <p className="text-sm text-muted-foreground">
          Worth Rs {rupees(stock?.valuePaisa ?? 0)}
          {(stock?.lowCount ?? 0) > 0 ? ` · ${stock?.lowCount} running low` : ""}
        </p>
      </header>

      {problem === null ? null : (
        <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {problem}
        </p>
      )}
      {said === null ? null : (
        <p role="status" className="mt-4 rounded-md border px-3 py-2 text-sm text-muted-foreground">
          {said}
        </p>
      )}

      <ul className="mt-4 divide-y rounded-lg border">
        {rows.length === 0 ? <li className="px-4 py-6 text-sm text-muted-foreground">Nothing on the shelves yet.</li> : null}
        {rows.map((row) => (
          <li key={row.materialId} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">
                  {row.name}
                  {row.alertSince === null ? null : <span className="ml-2 rounded bg-destructive/15 px-2 py-0.5 text-xs font-normal text-destructive">Running low</span>}
                  {row.onHand < 0 ? <span className="ml-2 rounded bg-destructive/15 px-2 py-0.5 text-xs font-normal text-destructive">Below zero</span> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {row.onHand} {UNIT_WORDS[row.unit]} on hand · warn at {row.lowStockAt} · worth Rs {rupees(row.valuePaisa)} · in {row.usedIn} recipe
                  {row.usedIn === 1 ? "" : "s"}
                </p>
              </div>
              <div className="flex gap-2">
                {mayRestock ? (
                  <Button variant="outline" disabled={busy} onClick={() => start(row, "restock")}>
                    Stock arrived
                  </Button>
                ) : null}
                {mayWaste ? (
                  <Button variant="outline" disabled={busy} onClick={() => start(row, "wastage")}>
                    Waste
                  </Button>
                ) : null}
                {mayCorrect ? (
                  <Button variant="outline" disabled={busy} onClick={() => start(row, "correction")}>
                    Correct
                  </Button>
                ) : null}
              </div>
            </div>

            {open?.row.materialId === row.materialId ? (
              <MoveForm
                kind={open.kind}
                unit={row.unit}
                draft={draft}
                setDraft={setDraft}
                busy={busy}
                onCancel={() => setOpen(null)}
                onSave={() => void save()}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function MoveForm({
  kind,
  unit,
  draft,
  setDraft,
  busy,
  onCancel,
  onSave,
}: {
  kind: Kind;
  unit: BaseUnit;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  busy: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  const amount = Number(draft.amount);
  const blank = draft.amount.trim() === "";
  const problem = blank ? null : amountProblem(amount, unit);
  const needsNote = kind !== "restock" && draft.note.trim() === "";
  const wrongWay = kind === "wastage" && amount <= 0 ? "Say how much was wasted, as a plain number." : null;
  const nothing = kind === "correction" && amount === 0 && !blank ? "A correction of nothing changes nothing." : null;
  const says = problem === null ? (wrongWay ?? nothing) : amountReason(problem, unit);

  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-4">
      <p className="font-medium">{TITLES[kind]}</p>
      <p className="mt-1 text-sm text-muted-foreground">{HELP[kind]}</p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="move-amount">Amount in {UNIT_WORDS[unit]}</Label>
          <Input id="move-amount" value={draft.amount} inputMode="decimal" onChange={(event) => setDraft({ ...draft, amount: event.target.value })} />
        </div>
        {kind === "restock" ? (
          <>
            <div>
              <Label htmlFor="move-cost">What one {unit} cost this time, in rupees</Label>
              <Input id="move-cost" value={draft.costRupees} inputMode="decimal" onChange={(event) => setDraft({ ...draft, costRupees: event.target.value })} />
            </div>
            <div>
              <Label htmlFor="move-vendor">Supplier</Label>
              <Input id="move-vendor" value={draft.vendor} onChange={(event) => setDraft({ ...draft, vendor: event.target.value })} />
            </div>
          </>
        ) : null}
        <div className={kind === "restock" ? "" : "sm:col-span-2"}>
          <Label htmlFor="move-note">{kind === "restock" ? "Note" : "Why"}</Label>
          <Input id="move-note" value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} />
        </div>
      </div>

      {says === null ? null : (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {says}
        </p>
      )}

      <div className="mt-3 flex gap-2">
        <Button disabled={busy || blank || says !== null || needsNote} onClick={onSave}>
          Save it
        </Button>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          Never mind
        </Button>
      </div>
    </div>
  );
}
