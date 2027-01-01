"use client";

import type { AdminOrderListResponse, AdminOrderRow, AdminRidersList, AdminRider } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRead, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { METHOD_WORDS, STATUS_TONE, STATUS_WORDS, whenWords } from "../orders/labels";

/**
 * Delivery and riders. Lists who is on call, which orders are waiting to go
 * out or already on the road, and lets a manager assign a rider to a ready
 * delivery. The whole screen is one read each of /admin/riders and
 * /admin/orders (filtered to delivery), both re-fetched after every change.
 */
export function DeliveryScreen() {
  const { authAsk, can } = useSession();
  const canAssign = can("delivery.assign");

  const riders = useRead<AdminRidersList>("/admin/riders", "The riders could not be read.");
  // Fresh + on the road + ready. Cancelled/refunded and past orders stay out.
  const deliveries = useRead<AdminOrderListResponse>(
    "/admin/orders?type=DELIVERY&pageSize=50",
    "The deliveries could not be read.",
  );

  const [form, setForm] = useState<{ name: string; phone: string; active: boolean }>({ name: "", phone: "", active: true });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    try {
      await job();
    } catch (fault) {
      setProblem(words(fault, "That could not be done."));
    } finally {
      setBusy(null);
    }
  };

  const addRider = () =>
    run("add", async () => {
      await authAsk("/admin/riders", { method: "POST", body: form });
      setForm({ name: "", phone: "", active: true });
      riders.reload();
    });

  const toggleRider = (rider: AdminRider) =>
    run(rider.id, async () => {
      await authAsk(`/admin/riders/${rider.id}`, {
        method: "PUT",
        body: { name: rider.name, phone: rider.phoneE164, active: !rider.active },
      });
      riders.reload();
    });

  const assign = (code: string, riderId: string) =>
    run(code, async () => {
      await authAsk(`/admin/orders/${code}/assign-rider`, { method: "POST", body: { riderId } });
      deliveries.reload();
      riders.reload();
    });

  const waiting = (deliveries.value?.rows ?? []).filter((row) => row.status === "READY" || row.status === "PREPARING");
  const enRoute = (deliveries.value?.rows ?? []).filter((row) => row.status === "OUT_FOR_DELIVERY");
  const recent = (deliveries.value?.rows ?? []).filter((row) => row.status === "DELIVERED").slice(0, 10);

  const error = riders.error ?? deliveries.error ?? problem;

  return (
    <section>
      <header>
        <h1 className="text-3xl font-semibold">Delivery and riders</h1>
        <p className="mt-1 text-sm text-muted-foreground">Who is on call, what is waiting to go, and what is on the road.</p>
      </header>

      {error === null ? null : (
        <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        {/* ------------------------------------------------------ riders */}
        <section aria-labelledby="riders-heading" className="rounded-lg border border-border bg-card p-5">
          <h2 id="riders-heading" className="text-xl font-semibold tracking-tight">Riders</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add a rider, switch them on or off for the shift.</p>

          {canAssign ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void addRider();
              }}
              className="mt-4 grid gap-3 rounded-md border border-border bg-background p-3 sm:grid-cols-[1.2fr_1fr_auto]"
            >
              <div>
                <Label htmlFor="rider-name">Name</Label>
                <Input id="rider-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
              </div>
              <div>
                <Label htmlFor="rider-phone">Mobile</Label>
                <Input id="rider-phone" inputMode="tel" placeholder="0300 1234567" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} required />
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={busy === "add" || form.name.trim() === "" || form.phone.trim() === ""}>
                  {busy === "add" ? "Adding…" : "Add rider"}
                </Button>
              </div>
            </form>
          ) : null}

          <ul className="mt-4 space-y-2">
            {(riders.value?.riders ?? []).map((rider) => (
              <li key={rider.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium">{rider.name}</p>
                  <p className="text-xs text-muted-foreground">{rider.phoneE164}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${rider.busy ? "bg-amber-100 text-amber-900" : rider.active ? "bg-emerald-100 text-emerald-900" : "bg-stone-200 text-stone-800"}`}>
                    {rider.busy ? "On a run" : rider.active ? "On call" : "Off today"}
                  </span>
                  {canAssign ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void toggleRider(rider)}>
                      {rider.active ? "Switch off" : "Switch on"}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
            {riders.value?.riders.length === 0 ? (
              <li className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">No riders yet. Add the first one above.</li>
            ) : null}
          </ul>
        </section>

        {/* -------------------------------------------------- deliveries */}
        <section className="space-y-4">
          <DeliveryList
            title="Waiting to go out"
            hint="Order is in the kitchen or ready. Assign a rider so it can leave."
            rows={waiting}
            riders={(riders.value?.riders ?? []).filter((r) => r.active && !r.busy)}
            canAssign={canAssign}
            busy={busy}
            onAssign={assign}
            accent="red"
          />
          <DeliveryList
            title="On the road"
            hint="Out for delivery. The rider will mark it done."
            rows={enRoute}
            riders={[]}
            canAssign={false}
            busy={busy}
            onAssign={assign}
            accent="amber"
          />
          <DeliveryList
            title="Delivered, last 10"
            hint="Recent handovers."
            rows={recent}
            riders={[]}
            canAssign={false}
            busy={busy}
            onAssign={assign}
            accent="green"
          />
        </section>
      </div>
    </section>
  );
}

function DeliveryList({
  title,
  hint,
  rows,
  riders,
  canAssign,
  busy,
  onAssign,
  accent,
}: {
  title: string;
  hint: string;
  rows: AdminOrderRow[];
  riders: AdminRider[];
  canAssign: boolean;
  busy: string | null;
  onAssign: (code: string, riderId: string) => void;
  accent: "red" | "amber" | "green";
}) {
  const ring = accent === "red" ? "border-red-200" : accent === "amber" ? "border-amber-200" : "border-emerald-200";
  return (
    <section aria-label={title} className={`rounded-lg border bg-card p-5 ${ring}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{rows.length}</span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
      {rows.length === 0 ? (
        <p className="mt-3 rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">Nothing here right now.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {rows.map((row) => (
            <li key={row.code} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">
                  <span className="font-mono text-xs text-muted-foreground">{row.code}</span> · {row.customerName}
                  <span className="ml-2 text-xs text-muted-foreground">··· {row.phoneTail}</span>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{whenWords(row.placedAt ?? row.createdAt)}</span>
                  <span>·</span>
                  <span className={`inline-block rounded-full px-2 py-0.5 font-medium ${STATUS_TONE[row.status]}`}>
                    {STATUS_WORDS[row.status]}
                  </span>
                  <span>·</span>
                  <span>{METHOD_WORDS[row.paymentMethod]}</span>
                  {row.riderName ? <><span>·</span><span className="font-medium text-foreground">Rider: {row.riderName}</span></> : null}
                </p>
              </div>
              {canAssign && riders.length > 0 ? (
                <select
                  aria-label={`Assign a rider to ${row.code}`}
                  disabled={busy === row.code}
                  defaultValue=""
                  onChange={(event) => {
                    const id = event.target.value;
                    event.target.value = "";
                    if (id) onAssign(row.code, id);
                  }}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Assign a rider…</option>
                  {riders.map((rider) => (
                    <option key={rider.id} value={rider.id}>{rider.name}</option>
                  ))}
                </select>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
