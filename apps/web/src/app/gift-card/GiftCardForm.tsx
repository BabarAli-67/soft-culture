"use client";

import { useState } from "react";
import { apiOrigin } from "@/lib/env";

type Mode = "buy" | "balance";

export function GiftCardForm() {
  const [mode, setMode] = useState<Mode>("buy");
  const [amount, setAmount] = useState("1000");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [bought, setBought] = useState<{ code: string; pin: string } | null>(null);
  const [balance, setBalance] = useState<{ balancePaisa: number } | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    setBought(null);
    setBalance(null);
    try {
      if (mode === "buy") {
        const response = await fetch(`${apiOrigin()}/v1/gift-cards/buy`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amountPaisa: Math.max(0, Math.floor(Number(amount) * 100)),
            ...(recipientPhone ? { recipientPhone } : {}),
          }),
        });
        if (!response.ok) {
          setProblem("Could not buy that card. Try again.");
          return;
        }
        const data = (await response.json()) as { code: string; pin: string };
        setBought(data);
      } else {
        const response = await fetch(`${apiOrigin()}/v1/gift-cards/balance`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, pin }),
        });
        if (response.status === 429) {
          setProblem("Too many tries. Give it a minute.");
          return;
        }
        if (!response.ok) {
          setProblem("That code and PIN didn't match.");
          return;
        }
        const data = (await response.json()) as { balancePaisa: number };
        setBalance(data);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-8">
      <div className="mb-4 inline-flex rounded-full border border-ink/10 p-1 text-sm">
        <button onClick={() => setMode("buy")} className={`rounded-full px-3 py-1 ${mode === "buy" ? "bg-ink text-cream" : ""}`}>Buy</button>
        <button onClick={() => setMode("balance")} className={`rounded-full px-3 py-1 ${mode === "balance" ? "bg-ink text-cream" : ""}`}>Check balance</button>
      </div>

      <form onSubmit={submit} className="space-y-4">
        {mode === "buy" ? (
          <>
            <label className="block text-sm">
              <span className="text-ink/80">Amount (PKR)</span>
              <input type="number" min={100} max={100000} value={amount} onChange={(event) => setAmount(event.target.value)} required className="mt-1 w-full rounded-md border border-ink/15 px-3 py-2" />
            </label>
            <label className="block text-sm">
              <span className="text-ink/80">Recipient phone (optional)</span>
              <input value={recipientPhone} onChange={(event) => setRecipientPhone(event.target.value)} placeholder="+9230..." className="mt-1 w-full rounded-md border border-ink/15 px-3 py-2" />
            </label>
          </>
        ) : (
          <>
            <label className="block text-sm">
              <span className="text-ink/80">Code</span>
              <input value={code} onChange={(event) => setCode(event.target.value)} required className="mt-1 w-full rounded-md border border-ink/15 px-3 py-2 uppercase" />
            </label>
            <label className="block text-sm">
              <span className="text-ink/80">PIN</span>
              <input value={pin} onChange={(event) => setPin(event.target.value)} inputMode="numeric" pattern="\d{4}" required className="mt-1 w-full rounded-md border border-ink/15 px-3 py-2" />
            </label>
          </>
        )}
        <button disabled={busy} className="rounded-full bg-ink px-5 py-2 text-cream">{busy ? "Working…" : mode === "buy" ? "Buy card" : "Check"}</button>
      </form>

      {problem ? <p className="mt-4 text-sm text-red-600">{problem}</p> : null}
      {bought ? (
        <div className="mt-6 rounded-md border border-ink/10 p-4">
          <p className="text-sm text-ink/70">We&apos;ve sent the code and PIN by WhatsApp. For your record:</p>
          <p className="mt-2 font-mono text-lg">{bought.code} · PIN {bought.pin}</p>
        </div>
      ) : null}
      {balance ? (
        <div className="mt-6 rounded-md border border-ink/10 p-4">
          <p className="text-sm text-ink/70">Balance</p>
          <p className="mt-1 text-2xl font-semibold">Rs {(balance.balancePaisa / 100).toLocaleString()}</p>
        </div>
      ) : null}
    </div>
  );
}
