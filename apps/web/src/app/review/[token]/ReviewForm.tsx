"use client";

import { useEffect, useState } from "react";
import { apiOrigin } from "@/lib/env";

type View = { orderCode: string; productName: string; alreadyRated: boolean };

export function ReviewForm({ token }: { token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const response = await fetch(`${apiOrigin()}/v1/reviews/${encodeURIComponent(token)}`);
        if (!response.ok) {
          setProblem("That review link is not valid, or it has run out of time.");
          return;
        }
        setView((await response.json()) as View);
      } catch {
        setProblem("We could not reach the shop just now. Try again in a moment.");
      }
    })();
  }, [token]);

  if (problem) return <p className="mt-6 text-ink/70">{problem}</p>;
  if (!view) return <p className="mt-6 text-ink/70">Loading…</p>;
  if (view.alreadyRated || sent) return <p className="mt-6 text-ink/70">Thanks — we have your rating.</p>;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch(`${apiOrigin()}/v1/reviews/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stars, comment: comment.trim() || undefined }),
      });
      if (!response.ok) {
        setProblem("That could not be saved. Try again in a moment.");
      } else {
        setSent(true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-6 space-y-5">
      <p className="text-ink/80">How was your <span className="font-medium">{view.productName}</span>?</p>
      <div className="flex gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setStars(n)}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            className={`text-3xl ${n <= stars ? "text-amber-500" : "text-ink/20"}`}
          >★</button>
        ))}
      </div>
      <label className="block">
        <span className="text-sm text-ink/70">A line or two, if you like</span>
        <textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={500} className="mt-1 w-full rounded-lg border border-ink/20 p-3" rows={3} />
      </label>
      <button type="submit" disabled={busy} className="rounded-full bg-ink px-5 py-2 text-cream">{busy ? "Sending…" : "Send"}</button>
    </form>
  );
}
