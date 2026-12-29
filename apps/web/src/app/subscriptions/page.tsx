import type { Metadata } from "next";
import { apiOrigin } from "@/lib/env";
import { BuyButtons } from "./BuyButtons";

export const metadata: Metadata = {
  title: "Subscriptions — Soft Culture",
  description: "Weekly beans and cup passes.",
  alternates: { canonical: "/subscriptions" },
};

interface Plan {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: "BEANS" | "CUPS";
  pricePaisa: number;
  periodDays: number;
  cupsIncluded: number | null;
}

async function readPlans(): Promise<Plan[]> {
  try {
    const response = await fetch(`${apiOrigin()}/v1/subscriptions/plans`, { next: { revalidate: 300 } });
    if (!response.ok) return [];
    const data = (await response.json()) as { plans: Plan[] };
    return data.plans;
  } catch {
    return [];
  }
}

export default async function SubscriptionsPage() {
  const plans = await readPlans();
  return (
    <main className="mx-auto max-w-5xl px-5 py-20 sm:px-10">
      <h1 className="display text-giant">Subscriptions</h1>
      <p className="mt-4 max-w-xl text-lg text-ink/70">Pick a plan. A cup pass lets you spend one cup at checkout; a beans bag arrives on schedule.</p>
      {plans.length === 0 ? (
        <p className="mt-10 text-ink/60">No plans on sale just now.</p>
      ) : (
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((plan) => (
            <li key={plan.id} className="rounded-xl border border-ink/10 p-5">
              <p className="text-xs uppercase tracking-wide text-bark">{plan.kind === "CUPS" ? "Cup pass" : "Beans"}</p>
              <h2 className="mt-2 text-lg font-semibold text-ink">{plan.name}</h2>
              <p className="mt-2 text-sm text-ink/70">{plan.description}</p>
              <p className="mt-4 text-2xl font-semibold">Rs {(plan.pricePaisa / 100).toLocaleString()}</p>
              <p className="mt-1 text-xs text-ink/60">
                Every {plan.periodDays} day{plan.periodDays === 1 ? "" : "s"}
                {plan.cupsIncluded ? ` · ${plan.cupsIncluded} cups` : ""}
              </p>
              <BuyButtons planId={plan.id} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
