"use client";

import type { Settings } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

/** The shop's own details: what it is called, where it is, how to reach it. */
export function BrandPanel({ settings, saved }: { settings: Settings; saved: (next: Settings) => void }) {
  const { authAsk } = useSession();
  const [form, setForm] = useState(settings.brand);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const field = (key: keyof typeof form, value: string | number | null) => {
    setForm((old) => ({ ...old, [key]: value }));
    setDone(false);
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await authAsk<Settings>("/admin/settings/brand", { method: "PUT", body: form });
      saved(next);
      setForm(next.brand);
      setDone(true);
    } catch (error) {
      setProblem(words(error, "The brand could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="brand-heading" className="rounded-lg border border-border bg-card p-4">
      <h2 id="brand-heading" className="text-xl font-semibold tracking-tight">
        The shop
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Name, address and where customers can reach it.</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="branch-name">Branch name</Label>
          <Input id="branch-name" value={form.branchName} onChange={(event) => field("branchName", event.target.value)} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="brand-name">Name on receipts</Label>
          <Input
            id="brand-name"
            value={form.brandName ?? ""}
            placeholder={form.branchName}
            onChange={(event) => field("brandName", event.target.value || null)}
            className="mt-1"
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="outlet-address">Address</Label>
          <Input
            id="outlet-address"
            value={form.outletAddress ?? ""}
            onChange={(event) => field("outletAddress", event.target.value || null)}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="outlet-phone">Phone</Label>
          <Input id="outlet-phone" value={form.outletPhone ?? ""} onChange={(event) => field("outletPhone", event.target.value || null)} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="support-email">Email for customers</Label>
          <Input
            id="support-email"
            type="email"
            value={form.supportEmail ?? ""}
            onChange={(event) => field("supportEmail", event.target.value || null)}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="outlet-lat">Latitude</Label>
          <Input
            id="outlet-lat"
            inputMode="decimal"
            value={form.lat === null ? "" : String(form.lat)}
            onChange={(event) => field("lat", event.target.value === "" ? null : Number(event.target.value))}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="outlet-lng">Longitude</Label>
          <Input
            id="outlet-lng"
            inputMode="decimal"
            value={form.lng === null ? "" : String(form.lng)}
            onChange={(event) => field("lng", event.target.value === "" ? null : Number(event.target.value))}
            className="mt-1"
          />
        </div>
      </div>

      <p className="mt-2 text-xs text-muted-foreground">Delivery distances are measured from this point.</p>

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      <div className="mt-4 flex items-center gap-3">
        <Button type="button" onClick={() => void save()} disabled={busy}>
          {busy ? "Saving…" : "Save the shop"}
        </Button>
        {done ? <span className="text-sm text-muted-foreground">Saved.</span> : null}
      </div>
    </section>
  );
}
