"use client";

import { useState } from "react";
import { apiOrigin } from "@/lib/env";

export function BuyButtons({ planId }: { planId: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [renewal, setRenewal] = useState<{ kind: string; url?: string } | null>(null);

  const buy = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch(`${apiOrigin()}/v1/subscriptions/buy`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId }),
      });
      if (response.status === 401) {
        setProblem("Please sign in first.");
      } else if (!response.ok) {
        setProblem("We could not sign you up. Try again in a moment.");
      } else {
        const data = (await response.json()) as { renewal: { kind: string; url?: string } };
        setRenewal(data.renewal);
      }
    } finally {
      setBusy(false);
    }
  };

  if (renewal) {
    return (
      <p className="mt-4 text-sm text-ink/80">
        You&apos;re signed up. {renewal.kind === "AUTO" ? "We'll charge the card on file each renewal." : "We'll send a renewal link when the time comes."}
      </p>
    );
  }

  return (
    <div className="mt-4">
      <button disabled={busy} onClick={buy} className="rounded-full bg-ink px-4 py-2 text-cream">{busy ? "Signing up…" : "Subscribe"}</button>
      {problem ? <p className="mt-2 text-sm text-red-600">{problem}</p> : null}
    </div>
  );
}
