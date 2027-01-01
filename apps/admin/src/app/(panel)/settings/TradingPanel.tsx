"use client";

import { PAYMENT_METHODS, type Settings, TRIGGER_WORDS, DEDUCTION_TRIGGERS } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, rupees, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { METHOD_WORDS } from "../orders/labels";

/** Money, delivery and how customers may pay. */
export function TradingPanel({ settings, saved }: { settings: Settings; saved: (next: Settings) => void }) {
  const { authAsk } = useSession();
  const [form, setForm] = useState(settings.trading);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const field = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((old) => ({ ...old, [key]: value }));
    setDone(false);
  };

  const toggle = (method: (typeof PAYMENT_METHODS)[number]) =>
    field("paymentMethods", form.paymentMethods.includes(method) ? form.paymentMethods.filter((one) => one !== method) : [...form.paymentMethods, method]);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await authAsk<Settings>("/admin/settings/trading", { method: "PUT", body: form });
      saved(next);
      setForm(next.trading);
      setDone(true);
    } catch (error) {
      setProblem(words(error, "The settings could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="trading-heading" className="rounded-lg border border-border bg-card p-4">
      <h2 id="trading-heading" className="text-xl font-semibold tracking-tight">
        Money and delivery
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Tax, delivery, cash cap and how the kitchen keeps pace.</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <Label htmlFor="tax">Tax, as a percentage</Label>
          <Input
            id="tax"
            inputMode="decimal"
            value={(form.taxBps / 100).toString()}
            onChange={(event) => field("taxBps", Math.round(Number(event.target.value || 0) * 100))}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="delivery-rate">Delivery, per kilometre</Label>
          <Input id="delivery-rate" inputMode="decimal" value={rupees(form.deliveryRatePaisa)} onChange={(event) => field("deliveryRatePaisa", paisaOf(event.target.value))} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="radius">How far it delivers, in kilometres</Label>
          <Input id="radius" inputMode="decimal" value={String(form.maxRadiusKm)} onChange={(event) => field("maxRadiusKm", Number(event.target.value || 0))} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="min-fee">Smallest delivery charge</Label>
          <Input
            id="min-fee"
            inputMode="decimal"
            placeholder="None"
            value={form.minDeliveryFeePaisa === null ? "" : rupees(form.minDeliveryFeePaisa)}
            onChange={(event) => field("minDeliveryFeePaisa", event.target.value === "" ? null : paisaOf(event.target.value))}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="free-over">Free delivery over</Label>
          <Input
            id="free-over"
            inputMode="decimal"
            placeholder="Never"
            value={form.freeDeliveryOverPaisa === null ? "" : rupees(form.freeDeliveryOverPaisa)}
            onChange={(event) => field("freeDeliveryOverPaisa", event.target.value === "" ? null : paisaOf(event.target.value))}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="cod-cap">Most cash on one order</Label>
          <Input id="cod-cap" inputMode="decimal" value={rupees(form.codCapPaisa)} onChange={(event) => field("codCapPaisa", paisaOf(event.target.value))} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="prep">Minutes to make a drink</Label>
          <Input id="prep" inputMode="numeric" value={String(form.prepTargetMinutes)} onChange={(event) => field("prepTargetMinutes", Number(event.target.value || 1))} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="stations">People making drinks at once</Label>
          <Input id="stations" inputMode="numeric" value={String(form.activeStations)} onChange={(event) => field("activeStations", Number(event.target.value || 1))} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="reserve">Stock kept back, as a percentage</Label>
          <Input
            id="reserve"
            inputMode="numeric"
            value={String(form.stockReservePercent)}
            onChange={(event) => field("stockReservePercent", Number(event.target.value || 0))}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="tables">Tables for dine-in</Label>
          <Input
            id="tables"
            inputMode="numeric"
            placeholder="0 turns dine-in off"
            value={String(form.tableCount)}
            onChange={(event) => field("tableCount", Number(event.target.value || 0))}
            className="mt-1"
          />
          <p className="mt-1 text-xs text-muted-foreground">Zero hides the dine-in option on the website.</p>
        </div>
      </div>

      <fieldset className="mt-6">
        <legend className="text-lg font-semibold">Ways to pay</legend>
        <p className="mt-1 text-xs text-muted-foreground">Cash, card and one &ldquo;Online payment&rdquo; channel backed by the shop&rsquo;s QR / bank details.</p>
        <div className="mt-3 flex flex-wrap gap-4">
          {/* EASYPAISA is kept in the enum for old orders, but the admin offers a
              single generic "Online payment" switch — JAZZCASH — instead of the
              two brand-specific ones. */}
          {PAYMENT_METHODS.filter((method) => method !== "EASYPAISA").map((method) => (
            <label key={method} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.paymentMethods.includes(method)} onChange={() => toggle(method)} className="size-4" />
              {METHOD_WORDS[method]}
            </label>
          ))}
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.codOtpRequired} onChange={(event) => field("codOtpRequired", event.target.checked)} className="size-4" />
          Ask for a phone code before taking a cash order
        </label>
      </fieldset>

      <fieldset className="mt-6">
        <legend className="text-sm font-medium">When stock comes off the shelf</legend>
        <div className="mt-2 flex flex-wrap gap-4">
          {DEDUCTION_TRIGGERS.map((trigger) => (
            <label key={trigger} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="deduction-trigger"
                checked={form.deductionTrigger === trigger}
                onChange={() => field("deductionTrigger", trigger)}
                className="size-4"
              />
              {TRIGGER_WORDS[trigger]}
            </label>
          ))}
        </div>
      </fieldset>

      <p className="mt-4 text-xs text-muted-foreground">
        A change here applies to new orders only. Every order keeps a copy of the rules it was placed under.
      </p>

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      <div className="mt-4 flex items-center gap-3">
        <Button type="button" onClick={() => void save()} disabled={busy}>
          {busy ? "Saving…" : "Save money and delivery"}
        </Button>
        {done ? <span className="text-sm text-muted-foreground">Saved.</span> : null}
      </div>
    </section>
  );
}
