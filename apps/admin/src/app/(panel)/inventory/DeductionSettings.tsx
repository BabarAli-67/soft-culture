"use client";

import type { DeductionSettings as Settings } from "@sc/shared";
import { DEDUCTION_TRIGGERS, TRIGGER_WORDS } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

/**
 * When stock comes off, and how much is kept back before a drink calls itself
 * sold out. Changing this never touches an order already placed: each one keeps
 * the rule it was placed under.
 */
export function DeductionSettingsPanel({ settings, reload }: { settings: Settings | null; reload: () => void }) {
  const { authAsk, can } = useSession();
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const now = draft ?? settings;
  const mayEdit = can("inventory.adjust");

  if (now === null) return null;

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await authAsk("/admin/inventory/settings", { method: "PUT", body: now });
      setDraft(null);
      reload();
    } catch (failure) {
      setProblem(words(failure, "That setting could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border p-4">
      <h2 className="text-lg font-semibold">When stock comes off</h2>
      <p className="mt-1 text-sm text-muted-foreground">Orders already placed keep the rule they were placed under.</p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="trigger">Take stock off</Label>
          <select
            id="trigger"
            value={now.deductionTrigger}
            disabled={!mayEdit || busy}
            onChange={(event) => setDraft({ ...now, deductionTrigger: event.target.value as Settings["deductionTrigger"] })}
            className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
          >
            {DEDUCTION_TRIGGERS.map((trigger) => (
              <option key={trigger} value={trigger}>
                {TRIGGER_WORDS[trigger]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="reserve">Keep back, as a percentage</Label>
          <Input
            id="reserve"
            value={String(now.stockReservePercent)}
            inputMode="numeric"
            disabled={!mayEdit || busy}
            onChange={(event) => setDraft({ ...now, stockReservePercent: Number(event.target.value) })}
          />
          <p className="mt-1 text-xs text-muted-foreground">A drink goes off the menu once a material is below one serving plus this much.</p>
        </div>
      </div>

      {problem === null ? null : (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}

      {mayEdit && draft !== null ? (
        <div className="mt-3 flex gap-2">
          <Button disabled={busy} onClick={() => void save()}>
            Save it
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => setDraft(null)}>
            Never mind
          </Button>
        </div>
      ) : null}
    </section>
  );
}
