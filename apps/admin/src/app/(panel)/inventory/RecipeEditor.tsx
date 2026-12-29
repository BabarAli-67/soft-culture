"use client";

import type { AdminMaterial, RecipeView } from "@sc/shared";
import { amountProblem, amountReason, UNIT_WORDS } from "@sc/shared";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rupees, useRead, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

/** What is being edited: a drink's own recipe, or what one add-on changes. */
export interface Subject {
  kind: "product" | "option";
  id: string;
}

interface Line {
  materialId: string;
  amount: string;
}

const pathOf = (subject: Subject) => (subject.kind === "product" ? `/admin/catalogue/products/${subject.id}/recipe` : `/admin/catalogue/add-on-options/${subject.id}/recipe`);

/**
 * The recipe: which raw materials go into one of a drink, and what each add-on
 * changes. Every amount is in its material's own unit — the unit is never
 * typed, it is shown — and the API checks it again before anything is saved.
 */
export function RecipeEditor({ subject, materials, onSaved }: { subject: Subject; materials: readonly AdminMaterial[]; onSaved: () => void }) {
  const { authAsk, can } = useSession();
  const saved = useRead<RecipeView>(pathOf(subject), "That recipe could not be read.");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const mayEdit = can("inventory.adjust");

  const living = materials.filter((material) => !material.isArchived);
  const byId = useMemo(() => new Map(materials.map((material) => [material.id, material])), [materials]);
  // Until something is typed, the lines on screen are the ones last saved.
  const current: Line[] = lines ?? (saved.value?.lines ?? []).map((line) => ({ materialId: line.materialId, amount: String(line.amount) }));

  const change = useCallback(
    (next: Line[]) => {
      setLines(next);
      setDone(false);
      setProblem(null);
    },
    [],
  );

  const save = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    try {
      const body = {
        lines: current
          .filter((line) => line.materialId !== "" && line.amount.trim() !== "")
          .map((line) => ({ materialId: line.materialId, unit: byId.get(line.materialId)?.unit ?? "g", amount: Number(line.amount) })),
      };
      await authAsk<RecipeView>(pathOf(subject), { method: "PUT", body });
      setLines(null);
      setDone(true);
      saved.reload();
      onSaved();
    } catch (failure) {
      setProblem(words(failure, "That recipe could not be saved."));
    } finally {
      setBusy(false);
    }
  }, [authAsk, byId, current, onSaved, saved, subject]);

  const trouble = current
    .filter((line) => line.materialId !== "" && line.amount.trim() !== "")
    .map((line) => {
      const material = byId.get(line.materialId);
      if (material === undefined) return "Choose a material on every line.";
      const problem = amountProblem(Number(line.amount), material.unit);
      if (problem !== null) return `${material.name}: ${amountReason(problem, material.unit)}`;
      if (Number(line.amount) === 0) return `${material.name}: an amount of nothing changes nothing.`;
      if (subject.kind === "product" && Number(line.amount) < 0) return `${material.name}: a drink cannot use less than none of something.`;
      return null;
    })
    .find((message) => message !== null);

  const cost = current.reduce((sum, line) => {
    const material = byId.get(line.materialId);
    if (material === undefined || line.amount.trim() === "") return sum;
    return sum + Math.ceil(Math.abs(Number(line.amount)) * material.costPerUnitPaisa);
  }, 0);

  return (
    <section className="mt-8 rounded-lg border p-4">
      <header>
        <h2 className="text-2xl font-semibold">{saved.value === null ? "Recipe" : saved.value.ownerName}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {subject.kind === "product"
            ? "What goes into one of these, in each material's own unit."
            : "What this add-on changes. A negative amount takes something out: oat milk replaces 180 ml of regular milk."}
        </p>
      </header>

      {saved.error === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {saved.error}
        </p>
      )}
      {problem === null ? null : (
        <p role="alert" className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {problem}
        </p>
      )}
      {done ? <p className="mt-3 text-sm text-muted-foreground">Saved.</p> : null}

      <ul className="mt-4 space-y-3">
        {current.map((line, index) => {
          const material = byId.get(line.materialId);
          return (
            <li key={index} className="flex flex-wrap items-end gap-3">
              <div className="min-w-56 flex-1">
                <Label htmlFor={`line-material-${index}`}>Material</Label>
                <select
                  id={`line-material-${index}`}
                  value={line.materialId}
                  disabled={!mayEdit}
                  onChange={(event) => change(current.map((one, at) => (at === index ? { ...one, materialId: event.target.value } : one)))}
                  className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
                >
                  <option value="">Choose one</option>
                  {living.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.name} ({one.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-40">
                <Label htmlFor={`line-amount-${index}`}>Amount{material === undefined ? "" : ` in ${UNIT_WORDS[material.unit]}`}</Label>
                <Input
                  id={`line-amount-${index}`}
                  value={line.amount}
                  inputMode="decimal"
                  disabled={!mayEdit}
                  onChange={(event) => change(current.map((one, at) => (at === index ? { ...one, amount: event.target.value } : one)))}
                />
              </div>
              {mayEdit ? (
                <Button type="button" variant="outline" onClick={() => change(current.filter((_, at) => at !== index))}>
                  Remove
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <p className="mt-4 text-sm text-muted-foreground">
        {current.length === 0 ? "Nothing in it yet." : `Costs about Rs ${rupees(cost)} each time.`}
        {saved.value === null || lines !== null ? null : ` Saved cost: Rs ${rupees(saved.value.totalCostPaisa)}.`}
      </p>

      {trouble === undefined ? null : (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {trouble}
        </p>
      )}

      {mayEdit ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => change([...current, { materialId: "", amount: "" }])}>
            Add a line
          </Button>
          <Button type="button" disabled={busy || trouble !== undefined} onClick={() => void save()}>
            Save the recipe
          </Button>
          {lines === null ? null : (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setLines(null);
                setProblem(null);
              }}
            >
              Undo my changes
            </Button>
          )}
        </div>
      ) : null}
    </section>
  );
}
