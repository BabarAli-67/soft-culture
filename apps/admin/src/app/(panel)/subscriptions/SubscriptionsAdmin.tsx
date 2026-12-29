"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "@/lib/session";

interface Plan {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: "BEANS" | "CUPS";
  pricePaisa: number;
  periodDays: number;
  cupsIncluded: number | null;
  autoCharge: boolean;
  isActive: boolean;
}

const empty: Omit<Plan, "id"> = {
  slug: "",
  name: "",
  description: "",
  kind: "BEANS",
  pricePaisa: 100_000,
  periodDays: 7,
  cupsIncluded: null,
  autoCharge: false,
  isActive: true,
};

export function SubscriptionsAdmin() {
  const session = useSession();
  const { authAsk } = session;
  const [plans, setPlans] = useState<Plan[]>([]);
  const [editing, setEditing] = useState<Plan | Omit<Plan, "id"> | null>(null);
  const isEditing = useMemo(() => editing !== null && "id" in editing, [editing]);

  useEffect(() => {
    void (async () => {
      const result = await authAsk<{ plans: Plan[] }>("/admin/subscription-plans");
      setPlans(result.plans);
    })();
  }, [authAsk]);

  const save = async () => {
    if (!editing) return;
    const body = JSON.stringify(editing);
    if ("id" in editing) {
      await authAsk(`/admin/subscription-plans/${editing.id}`, { method: "PUT", body });
    } else {
      await authAsk("/admin/subscription-plans", { method: "POST", body });
    }
    const result = await authAsk<{ plans: Plan[] }>("/admin/subscription-plans");
    setPlans(result.plans);
    setEditing(null);
  };

  return (
    <div className="p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Subscription plans</h1>
        <button onClick={() => setEditing(empty)} className="rounded-md bg-emerald-600 px-4 py-2 text-white">New plan</button>
      </div>
      <table className="mt-6 w-full text-sm">
        <thead className="text-left">
          <tr><th>Name</th><th>Kind</th><th>Price</th><th>Period</th><th>Cups</th><th>Live</th><th /></tr>
        </thead>
        <tbody>
          {plans.map((plan) => (
            <tr key={plan.id} className="border-t">
              <td className="py-2">{plan.name}</td>
              <td>{plan.kind}</td>
              <td>Rs {(plan.pricePaisa / 100).toLocaleString()}</td>
              <td>{plan.periodDays}d</td>
              <td>{plan.cupsIncluded ?? "—"}</td>
              <td>{plan.isActive ? "Yes" : "No"}</td>
              <td><button onClick={() => setEditing(plan)} className="text-emerald-700">Edit</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing !== null ? (
        <div className="fixed inset-0 grid place-items-center bg-black/50">
          <div className="w-full max-w-lg rounded-lg bg-white p-6">
            <h2 className="text-lg font-semibold">{isEditing ? "Edit plan" : "New plan"}</h2>
            <div className="mt-4 space-y-3 text-sm">
              <label className="block">Slug<input className="mt-1 w-full border px-2 py-1" value={editing.slug} onChange={(event) => setEditing({ ...editing, slug: event.target.value })} /></label>
              <label className="block">Name<input className="mt-1 w-full border px-2 py-1" value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
              <label className="block">Description<textarea className="mt-1 w-full border px-2 py-1" value={editing.description} onChange={(event) => setEditing({ ...editing, description: event.target.value })} /></label>
              <label className="block">Kind<select className="mt-1 w-full border px-2 py-1" value={editing.kind} onChange={(event) => setEditing({ ...editing, kind: event.target.value as "BEANS" | "CUPS", cupsIncluded: event.target.value === "CUPS" ? (editing.cupsIncluded ?? 20) : null })}><option value="BEANS">Beans</option><option value="CUPS">Cups</option></select></label>
              <label className="block">Price (PKR)<input type="number" className="mt-1 w-full border px-2 py-1" value={editing.pricePaisa / 100} onChange={(event) => setEditing({ ...editing, pricePaisa: Math.max(0, Math.floor(Number(event.target.value) * 100)) })} /></label>
              <label className="block">Period (days)<input type="number" className="mt-1 w-full border px-2 py-1" value={editing.periodDays} onChange={(event) => setEditing({ ...editing, periodDays: Math.max(1, Number(event.target.value)) })} /></label>
              {editing.kind === "CUPS" ? (
                <label className="block">Cups included<input type="number" className="mt-1 w-full border px-2 py-1" value={editing.cupsIncluded ?? 20} onChange={(event) => setEditing({ ...editing, cupsIncluded: Math.max(1, Number(event.target.value)) })} /></label>
              ) : null}
              <label className="flex items-center gap-2"><input type="checkbox" checked={editing.autoCharge} onChange={(event) => setEditing({ ...editing, autoCharge: event.target.checked })} />Auto-charge on renewal</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={editing.isActive} onChange={(event) => setEditing({ ...editing, isActive: event.target.checked })} />Active</label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="rounded border px-3 py-1">Cancel</button>
              <button onClick={save} className="rounded bg-emerald-600 px-3 py-1 text-white">Save</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
