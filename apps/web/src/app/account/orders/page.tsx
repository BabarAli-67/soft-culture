"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { customerOrdersListSchema, type CustomerOrdersList, reorderPlanSchema } from "@sc/shared";
import { useEffect, useState } from "react";
import { getMe, why } from "@/lib/account/api";
import { fillCartFromPlan, problemWords } from "@/lib/account/reorder";
import { formatPkr } from "@/lib/format";
import { openCart } from "@/components/cart/drawer-state";

/** Past orders, with an Order again button on each. */
export default function AccountOrdersPage() {
  const router = useRouter();
  const [data, setData] = useState<CustomerOrdersList | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const answer = await getMe("/me/orders", customerOrdersListSchema);
      if (!answer.ok) {
        if (answer.problem.status === 401) {
          router.replace("/account/sign-in?from=/account/orders");
          return;
        }
        setProblem(why(answer.problem, "Your past orders could not be read."));
        return;
      }
      setData(answer.value);
    })();
  }, [router]);

  const orderAgain = async (code: string) => {
    setBusy(code);
    setNotes(null);
    const answer = await getMe(`/me/orders/${code}/reorder`, reorderPlanSchema);
    setBusy(null);
    if (!answer.ok) {
      setProblem(why(answer.problem, "That order could not be rebuilt."));
      return;
    }
    const { added, full } = fillCartFromPlan(answer.value);
    const missing = answer.value.problems.map((one) => problemWords(one.name, one.reason, one.detail));
    const messageParts: string[] = [];
    if (added > 0) messageParts.push(`${added} line${added === 1 ? "" : "s"} back in the cart.`);
    if (full > 0) messageParts.push(`${full} could not fit — the cart was full.`);
    if (missing.length > 0) messageParts.push(missing.join(" "));
    setNotes(messageParts.join(" "));
    if (added > 0) openCart();
  };

  if (problem !== null) return <p role="alert" className="text-sm text-mocha">{problem}</p>;
  if (data === null) return <p className="text-sm text-ink/60">Reading your orders…</p>;

  return (
    <>
      <p className="eyebrow text-bark"><Link href="/account" className="underline underline-offset-2">Account</Link></p>
      <h1 className="display mt-2 text-3xl">Past orders</h1>

      {notes === null ? null : (
        <p role="status" className="mt-5 rounded-2xl bg-milk px-4 py-3 text-sm">
          {notes}
        </p>
      )}

      {data.orders.length === 0 ? (
        <p className="mt-6 text-sm text-ink/70">
          Nothing yet. <Link href="/menu" className="underline underline-offset-2">Order a coffee</Link> and it shows up here.
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-ink/10">
          {data.orders.map((order) => (
            <li key={order.code} className="py-4">
              <div className="flex items-baseline justify-between gap-4">
                <p className="font-mono tracking-wide">{order.code}</p>
                <p className="font-bold">{formatPkr(order.totalPaisa)}</p>
              </div>
              <p className="mt-1 text-sm text-ink/70">{order.itemsPreview.join(", ")}</p>
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <Link href={`/order/${order.code}`} className="text-sm underline underline-offset-2">
                  Open
                </Link>
                <button
                  type="button"
                  onClick={() => void orderAgain(order.code)}
                  disabled={busy !== null}
                  className="h-9 rounded-full bg-ink px-4 text-sm font-semibold text-milk disabled:opacity-50"
                >
                  {busy === order.code ? "Rebuilding…" : "Order again"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
