"use client";

import type { AdminMaterial, BaseUnit } from "@sc/shared";
import { amountProblem, amountReason, BASE_UNITS, UNIT_WORDS } from "@sc/shared";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, rupees, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

interface Draft {
  name: string;
  unit: BaseUnit;
  costRupees: string;
  lowStockAt: string;
  supplier: string;
}

const empty: Draft = { name: "", unit: "g", costRupees: "0", lowStockAt: "0", supplier: "" };
const draftOf = (row: AdminMaterial): Draft => ({
  name: row.name,
  unit: row.unit,
  costRupees: rupees(row.costPerUnitPaisa),
  lowStockAt: String(row.lowStockAt),
  supplier: row.supplier ?? "",
});

/** What the kitchen buys: beans, milk, syrup, cups. */
export function MaterialsPanel({ materials, reload }: { materials: readonly AdminMaterial[]; reload: () => void }) {
  const { authAsk, can } = useSession();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(empty);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mayEdit = can("inventory.adjust");

  const body = () => ({
    name: draft.name.trim(),
    unit: draft.unit,
    costPerUnitPaisa: paisaOf(draft.costRupees),
    lowStockAt: Number(draft.lowStockAt),
    supplier: draft.supplier.trim() === "" ? null : draft.supplier.trim(),
  });

  const run = useCallback(
    async (work: () => Promise<unknown>, fallback: string) => {
      setBusy(true);
      setProblem(null);
      try {
        await work();
        setEditing(null);
        reload();
      } catch (failure) {
        setProblem(words(failure, fallback));
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );

  const wrongAmount = amountProblem(Number(draft.lowStockAt), draft.unit);

  return (
    <section>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Raw materials</h2>
          <p className="mt-1 text-sm text-muted-foreground">What each one costs, and when to warn that it is running low.</p>
        </div>
        {mayEdit ? (
          <Button
            onClick={() => {
              setDraft(empty);
              setEditing("new");
            }}
          >
            Add a material
          </Button>
        ) : null}
      </header>

      {problem === null ? null : (
        <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {problem}
        </p>
      )}

      {editing === "new" ? (
        <Editor
          draft={draft}
          setDraft={setDraft}
          busy={busy}
          wrong={wrongAmount === null ? null : amountReason(wrongAmount, draft.unit)}
          lockUnit={false}
          onCancel={() => setEditing(null)}
          onSave={() => void run(() => authAsk("/admin/materials", { method: "POST", body: body() }), "That material could not be saved.")}
        />
      ) : null}

      <ul className="mt-4 divide-y rounded-lg border">
        {materials.length === 0 ? <li className="px-4 py-6 text-sm text-muted-foreground">Nothing yet. Add the beans, the milk and the cups.</li> : null}
        {materials.map((row) => (
          <li key={row.id} className="px-4 py-3">
            {editing === row.id ? (
              <Editor
                draft={draft}
                setDraft={setDraft}
                busy={busy}
                wrong={wrongAmount === null ? null : amountReason(wrongAmount, draft.unit)}
                lockUnit={row.usedBy > 0}
                onCancel={() => setEditing(null)}
                onSave={() =>
                  void run(() => authAsk(`/admin/materials/${row.id}`, { method: "PATCH", body: body(), headers: { "If-Match": String(row.version) } }), "That material could not be saved.")
                }
              />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {row.name}
                    {row.isArchived ? <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs font-normal">Put away</span> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Rs {rupees(row.costPerUnitPaisa)} per {row.unit} · warn at {row.lowStockAt} {UNIT_WORDS[row.unit]} · {row.supplier ?? "no supplier"} · in {row.usedBy} recipe
                    {row.usedBy === 1 ? "" : "s"}
                  </p>
                </div>
                {mayEdit ? (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setDraft(draftOf(row));
                        setEditing(row.id);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () => authAsk(`/admin/materials/${row.id}/archive`, { method: "POST", body: { archived: !row.isArchived }, headers: { "If-Match": String(row.version) } }),
                          "That material could not be put away.",
                        )
                      }
                    >
                      {row.isArchived ? "Bring back" : "Put away"}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Editor({
  draft,
  setDraft,
  busy,
  wrong,
  lockUnit,
  onSave,
  onCancel,
}: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  busy: boolean;
  wrong: string | null;
  lockUnit: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="grid gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div>
        <Label htmlFor="material-name">Name</Label>
        <Input id="material-name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required maxLength={120} />
      </div>
      <div>
        <Label htmlFor="material-unit">Measured in</Label>
        <select
          id="material-unit"
          value={draft.unit}
          disabled={lockUnit}
          onChange={(event) => setDraft({ ...draft, unit: event.target.value as BaseUnit })}
          className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm disabled:opacity-50"
        >
          {BASE_UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {UNIT_WORDS[unit]} ({unit})
            </option>
          ))}
        </select>
        {lockUnit ? <p className="mt-1 text-xs text-muted-foreground">Recipes are written in this unit, so it cannot change.</p> : null}
      </div>
      <div>
        <Label htmlFor="material-cost">Cost of one {draft.unit}, in rupees</Label>
        <Input id="material-cost" value={draft.costRupees} onChange={(event) => setDraft({ ...draft, costRupees: event.target.value })} inputMode="decimal" />
      </div>
      <div>
        <Label htmlFor="material-low">Warn at, in {UNIT_WORDS[draft.unit]}</Label>
        <Input id="material-low" value={draft.lowStockAt} onChange={(event) => setDraft({ ...draft, lowStockAt: event.target.value })} inputMode="decimal" aria-invalid={wrong !== null} />
        {wrong === null ? null : <p className="mt-1 text-xs text-destructive">{wrong}</p>}
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="material-supplier">Supplier</Label>
        <Input id="material-supplier" value={draft.supplier} onChange={(event) => setDraft({ ...draft, supplier: event.target.value })} maxLength={120} />
      </div>
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" disabled={busy || draft.name.trim() === "" || wrong !== null}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
