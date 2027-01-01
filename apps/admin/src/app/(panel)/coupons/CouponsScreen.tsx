"use client";

import {
  type Coupon,
  type CouponKind,
  type CouponList,
  type CouponScope,
  COUPON_KINDS,
  COUPON_SCOPES,
  KIND_WORDS,
  SCOPE_WORDS,
  basisPointsFrom,
  codeProblem,
  percentOf,
  type RedemptionList,
  tidyCode,
} from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, useRead, words } from "@/lib/catalogue";
import { karachiDay } from "@/lib/dates";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { money } from "../dashboard/Figures";

/** What a code takes off, in a few words. */
function worth(one: Coupon): string {
  if (one.kind === "FREE_DELIVERY") return "Free delivery";
  if (one.kind === "PERCENT") {
    return `${percentOf(one.value)}% off${one.maxDiscountPaisa === null ? "" : `, up to ${money(one.maxDiscountPaisa)}`}`;
  }
  return `${money(one.value)} off`;
}

/** Whether a code is usable today, and why not when it is not. */
function standing(one: Coupon, today: string): { label: string; tone: string } {
  if (!one.isActive) return { label: "Switched off", tone: "bg-muted text-muted-foreground" };
  if (one.endsAt.slice(0, 10) < today) return { label: "Finished", tone: "bg-muted text-muted-foreground" };
  if (one.startsAt.slice(0, 10) > today) return { label: "Not started", tone: "bg-amber-100 text-amber-900" };
  if (one.totalCap !== null && one.used >= one.totalCap) return { label: "Used up", tone: "bg-destructive/15 text-destructive" };
  return { label: "In use", tone: "bg-emerald-100 text-emerald-900" };
}

/** Thirty days ahead of the given day, as a plain YYYY-MM-DD. */
function monthAhead(today: string): string {
  const [y, m, d] = today.split("-").map((part) => Number(part));
  const base = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  base.setUTCDate(base.getUTCDate() + 30);
  return base.toISOString().slice(0, 10);
}

const blank = (today: string) => ({
  code: "",
  kind: "PERCENT" as CouponKind,
  /** Percent for a share, rupees for an amount. Turned into the server's units on save. */
  value: "",
  minOrder: "",
  maxDiscount: "",
  totalCap: "",
  perCustomerCap: "",
  startsOn: today,
  // Default to a 30-day window so the usual "endsAt must come after startsAt"
  // rule doesn't block a quick save on the same day.
  endsOn: monthAhead(today),
  scope: "ALL" as CouponScope,
  firstOrderOnly: false,
  stackable: false,
});

/**
 * Discount codes: what they take off, who may use them, and who has.
 *
 * Nothing here decides what a customer pays. These are the terms; the server
 * applies them when the cart is priced and again when the order is placed.
 */
export function CouponsScreen() {
  const { authAsk } = useSession();
  const today = karachiDay(new Date());
  const { value, error, loading, set } = useRead<CouponList>("/admin/coupons", "The codes could not be read.");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [form, setForm] = useState(blank(today));
  const [uses, setUses] = useState<RedemptionList | null>(null);

  const field = <K extends keyof ReturnType<typeof blank>>(key: K, at: ReturnType<typeof blank>[K]) =>
    setForm((old) => ({ ...old, [key]: at }));

  const add = async () => {
    const code = tidyCode(form.code);
    if (codeProblem(code) !== null) {
      setProblem("A code is 3 to 32 letters and numbers.");
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      set(
        await authAsk<CouponList>("/admin/coupons", {
          method: "POST",
          body: {
            code,
            kind: form.kind,
            // A share is kept in basis points, so 12.5% is exact rather than nearly.
            value: form.kind === "PERCENT" ? basisPointsFrom(Number(form.value || "0")) : form.kind === "FIXED" ? paisaOf(form.value || "0") : 0,
            minOrderPaisa: paisaOf(form.minOrder || "0"),
            // An empty box and a zero both mean "no ceiling"; the server refuses a 0.
            maxDiscountPaisa:
              form.maxDiscount.trim() === "" || Number(form.maxDiscount) <= 0 ? null : paisaOf(form.maxDiscount),
            totalCap: form.totalCap.trim() === "" ? null : Number(form.totalCap),
            perCustomerCap: form.perCustomerCap.trim() === "" ? null : Number(form.perCustomerCap),
            startsAt: `${form.startsOn}T00:00:00+05:00`,
            endsAt: `${form.endsOn}T23:59:59+05:00`,
            scope: form.scope,
            firstOrderOnly: form.firstOrderOnly,
            stackable: form.stackable,
          },
        }),
      );
      setAdding(false);
      setForm(blank(today));
    } catch (wrong) {
      setProblem(words(wrong, "That code could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const switchIt = async (one: Coupon) => {
    setBusy(true);
    setProblem(null);
    try {
      set(await authAsk<CouponList>(`/admin/coupons/${one.id}/active`, { method: "PUT", body: { isActive: !one.isActive } }));
    } catch (wrong) {
      setProblem(words(wrong, "That code could not be switched."));
    } finally {
      setBusy(false);
    }
  };

  const look = async (one: Coupon) => {
    setProblem(null);
    try {
      setUses(await authAsk<RedemptionList>(`/admin/coupons/${one.id}/uses`));
    } catch (wrong) {
      setProblem(words(wrong, "Those uses could not be read."));
    }
  };

  return (
    <section>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Coupons</h1>
          <p className="mt-1 text-sm text-muted-foreground">Discount codes and who may use them.</p>
        </div>
        <Button type="button" variant="outline" onClick={() => setAdding((old) => !old)}>
          {adding ? "Never mind" : "Add a code"}
        </Button>
      </header>

      {(error ?? problem) === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error ?? problem}
        </p>
      )}

      {adding ? (
        <form
          className="mt-6 grid gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <div>
            <Label htmlFor="code">The code</Label>
            <Input
              id="code"
              value={form.code}
              placeholder="SAVE20"
              onChange={(event) => field("code", event.target.value)}
              className="mt-1 font-mono tracking-wide"
            />
            <p className="mt-1 text-xs text-muted-foreground">Capitals and spaces do not matter to a customer.</p>
          </div>
          <div>
            <Label htmlFor="kind">What it takes off</Label>
            <select
              id="kind"
              value={form.kind}
              onChange={(event) => field("kind", event.target.value as CouponKind)}
              className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {COUPON_KINDS.map((one) => (
                <option key={one} value={one}>
                  {KIND_WORDS[one]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="value">{form.kind === "PERCENT" ? "How many percent" : form.kind === "FIXED" ? "How many rupees" : "Nothing to set"}</Label>
            <Input
              id="value"
              inputMode="decimal"
              disabled={form.kind === "FREE_DELIVERY"}
              value={form.kind === "FREE_DELIVERY" ? "" : form.value}
              onChange={(event) => field("value", event.target.value)}
              className="mt-1"
            />
          </div>

          <div>
            <Label htmlFor="min-order">Smallest order, in rupees</Label>
            <Input id="min-order" inputMode="decimal" value={form.minOrder} onChange={(event) => field("minOrder", event.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="max-discount">Most it can take off</Label>
            <Input
              id="max-discount"
              inputMode="decimal"
              disabled={form.kind !== "PERCENT"}
              value={form.maxDiscount}
              placeholder="No ceiling"
              onChange={(event) => field("maxDiscount", event.target.value)}
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="scope">What it applies to</Label>
            <select
              id="scope"
              value={form.scope}
              onChange={(event) => field("scope", event.target.value as CouponScope)}
              className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {COUPON_SCOPES.filter((one) => one === "ALL").map((one) => (
                <option key={one} value={one}>
                  {SCOPE_WORDS[one]}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">Picking drinks or kinds arrives with the menu picker.</p>
          </div>

          <div>
            <Label htmlFor="total-cap">How many times in all</Label>
            <Input id="total-cap" inputMode="numeric" placeholder="No limit" value={form.totalCap} onChange={(event) => field("totalCap", event.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="per-cap">How many times each customer</Label>
            <Input
              id="per-cap"
              inputMode="numeric"
              placeholder="No limit"
              value={form.perCustomerCap}
              onChange={(event) => field("perCustomerCap", event.target.value)}
              className="mt-1"
            />
            <p className="mt-1 text-xs text-muted-foreground">Counted by phone number.</p>
          </div>
          <div className="flex items-end gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.firstOrderOnly} onChange={(event) => field("firstOrderOnly", event.target.checked)} />
              First order only
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.stackable} onChange={(event) => field("stackable", event.target.checked)} />
              With other codes
            </label>
          </div>

          <div>
            <Label htmlFor="starts">Starts on</Label>
            <Input id="starts" type="date" value={form.startsOn} onChange={(event) => field("startsOn", event.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="ends">Ends after</Label>
            <Input id="ends" type="date" value={form.endsOn} onChange={(event) => field("endsOn", event.target.value)} className="mt-1" />
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save the code"}
            </Button>
          </div>
        </form>
      ) : null}

      {value === null || value.coupons.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">{loading ? "Reading the codes…" : "No codes yet."}</p>
      ) : (
        <table className="mt-6 w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="py-2 font-medium">Code</th>
              <th className="py-2 font-medium">Takes off</th>
              <th className="py-2 font-medium">Who may use it</th>
              <th className="py-2 font-medium">Used</th>
              <th className="py-2 font-medium">Until</th>
              <th className="py-2 font-medium">How it stands</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {value.coupons.map((one) => {
              const how = standing(one, today);
              return (
                <tr key={one.id} className="border-t border-border align-top">
                  <td className="py-2 font-mono tracking-wide">{one.code}</td>
                  <td className="py-2">
                    {worth(one)}
                    {one.minOrderPaisa > 0 ? (
                      <span className="block text-xs text-muted-foreground">on orders over {money(one.minOrderPaisa)}</span>
                    ) : null}
                  </td>
                  <td className="py-2 text-xs text-muted-foreground">
                    {SCOPE_WORDS[one.scope]}
                    {one.firstOrderOnly ? " · first order only" : ""}
                    {one.perCustomerCap === null ? "" : ` · ${one.perCustomerCap} each`}
                  </td>
                  <td className="py-2 tabular-nums">
                    {one.used}
                    {one.totalCap === null ? "" : ` of ${one.totalCap}`}
                  </td>
                  <td className="py-2">{one.endsAt.slice(0, 10)}</td>
                  <td className="py-2">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs", how.tone)}>{how.label}</span>
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <Button type="button" variant="outline" size="sm" className="mr-2" onClick={() => void look(one)}>
                      Who used it
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void switchIt(one)}>
                      {one.isActive ? "Switch off" : "Switch on"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {uses === null ? null : (
        <div className="mt-6 rounded-lg border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-sm font-medium">
              Who used <span className="font-mono">{uses.coupon.code}</span>
            </h2>
            <Button type="button" variant="outline" size="sm" onClick={() => setUses(null)}>
              Close
            </Button>
          </div>
          {uses.redemptions.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nobody has used it yet.</p>
          ) : (
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium">Order</th>
                  <th className="py-2 font-medium">Phone</th>
                  <th className="py-2 font-medium">Taken off</th>
                  <th className="py-2 font-medium">When</th>
                </tr>
              </thead>
              <tbody>
                {uses.redemptions.map((one) => (
                  <tr key={one.id} className="border-t border-border">
                    <td className="py-2">{one.orderCode}</td>
                    <td className="py-2">{one.phoneE164}</td>
                    <td className="py-2 tabular-nums">{money(one.discountPaisa)}</td>
                    <td className="py-2">{new Date(one.createdAt).toLocaleString("en-PK")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
