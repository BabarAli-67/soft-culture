"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { reorderPlanSchema, type ReorderPlan } from "@sc/shared";
import { useEffect, useState } from "react";
import { openCart } from "@/components/cart/drawer-state";
import { getMe, why } from "@/lib/account/api";
import { fillCartFromPlan, problemWords } from "@/lib/account/reorder";

/**
 * Reads the reorder plan for the token in the URL, fills the cart, and sends
 * the customer to the menu with the drawer open. Problems are shown here; a
 * link older than thirty days is refused by the server and the customer is
 * told plainly.
 */
export function ReorderClient({ token }: { token: string }) {
  const router = useRouter();
  const [plan, setPlan] = useState<ReorderPlan | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const answer = await getMe(`/reorder/${encodeURIComponent(token)}`, reorderPlanSchema).catch(() => null);
      if (answer === null) {
        setProblem("We could not reach the shop. Try again?");
        return;
      }
      if (!answer.ok) {
        setProblem(why(answer.problem, "That link is not valid, or it has run out of time."));
        return;
      }
      setPlan(answer.value);
      const { added } = fillCartFromPlan(answer.value);
      if (added > 0 && answer.value.problems.length === 0) {
        openCart();
        router.replace("/menu");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (problem !== null) {
    return (
      <>
        <h1 className="display text-3xl">That link is not working.</h1>
        <p className="mt-3 text-sm text-ink/70">{problem}</p>
        <p className="mt-6">
          <Link href="/menu" className="underline underline-offset-2">Take me to the menu</Link>
        </p>
      </>
    );
  }

  if (plan === null) return <p className="text-sm text-ink/60">Opening your order…</p>;

  return (
    <>
      <h1 className="display text-3xl">Order again</h1>
      {plan.problems.length > 0 ? (
        <ul role="status" className="mt-5 space-y-2 rounded-2xl bg-milk px-4 py-3 text-sm">
          {plan.problems.map((one, index) => (
            <li key={`${one.reason}-${index}`}>• {problemWords(one.name, one.reason, one.detail)}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-5 text-sm text-ink/70">
        {plan.lines.length} line{plan.lines.length === 1 ? "" : "s"} back in your cart at today&rsquo;s prices.
      </p>
      <div className="mt-6 flex gap-3">
        <button
          type="button"
          onClick={() => {
            openCart();
            router.replace("/menu");
          }}
          className="h-11 rounded-full bg-ink px-6 text-sm font-semibold text-milk"
        >
          Open the cart
        </button>
        <Link href="/menu" className="flex h-11 items-center text-sm underline underline-offset-2">
          Keep browsing
        </Link>
      </div>
    </>
  );
}
