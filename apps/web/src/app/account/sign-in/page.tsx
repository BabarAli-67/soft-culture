"use client";

import { useRouter } from "next/navigation";
import {
  customerMeSchema,
  customerStartResponseSchema,
  
} from "@sc/shared";
import { tidyPhone } from "@/app/checkout/details";
import { type FormEvent, useState } from "react";
import { postMe, why } from "@/lib/account/api";

/** Pakistani numbers only; the API's phone schema asks for +92 and twelve digits. */
const asE164 = (typed: string): string => tidyPhone(typed);

type Step = "phone" | "code";

/**
 * Sign-in for the shop: a phone, a six-digit code, and the shop knows who you
 * are. Nothing else is asked for. Ordering as a guest still works through the
 * ordinary checkout.
 */
export default function SignInPage() {
  const router = useRouter();
  // Reading the search param on the client, so this page can stay static and
  // render while JavaScript boots (no Suspense wrapper needed).
  const from =
    typeof window === "undefined"
      ? "/account"
      : new URLSearchParams(window.location.search).get("from") ?? "/account";

  const [step, setStep] = useState<Step>("phone");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const answer = await postMe("/customer/auth/start", { phone: asE164(phone) }, customerStartResponseSchema).catch(() => null);
    setBusy(false);
    if (answer === null) return setProblem("We could not reach the shop. Try again?");
    if (!answer.ok) return setProblem(why(answer.problem, "That number was not accepted."));
    setStep("code");
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const answer = await postMe(
      "/customer/auth/verify",
      { phone: asE164(phone), code: code.trim(), name: name.trim() },
      customerMeSchema,
    ).catch(() => null);
    setBusy(false);
    if (answer === null) return setProblem("We could not reach the shop. Try again?");
    if (!answer.ok) return setProblem(why(answer.problem, "That code is not right."));
    router.replace(from);
  };

  return (
    <>
      <h1 className="display text-3xl">Sign in</h1>
      <p className="mt-2 text-sm text-ink/70">Your phone, a six-digit code, and the shop knows who you are.</p>

      {step === "phone" ? (
        <form onSubmit={(event) => void send(event)} className="mt-8 space-y-5">
          <div>
            <label htmlFor="sc-name" className="eyebrow mb-2 block text-bark">
              What may we call you
            </label>
            <input
              id="sc-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={80}
              className="h-11 w-full rounded-full bg-milk px-4 ring-1 ring-ink/10"
            />
          </div>
          <div>
            <label htmlFor="sc-phone" className="eyebrow mb-2 block text-bark">
              Phone
            </label>
            <input
              id="sc-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="03xx xxxxxxx"
              required
              className="h-11 w-full rounded-full bg-milk px-4 ring-1 ring-ink/10"
            />
          </div>
          <button type="submit" disabled={busy || name.trim() === "" || phone.trim() === ""} className="h-11 rounded-full bg-ink px-6 text-sm font-semibold text-milk disabled:opacity-50">
            {busy ? "Sending…" : "Send me a code"}
          </button>
        </form>
      ) : (
        <form onSubmit={(event) => void verify(event)} className="mt-8 space-y-5">
          <p className="text-sm text-ink/70">A six-digit code is on its way to {phone || "your phone"}.</p>
          <div>
            <label htmlFor="sc-code" className="eyebrow mb-2 block text-bark">
              Code
            </label>
            <input
              id="sc-code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              className="h-11 w-full rounded-full bg-milk px-4 font-mono tracking-widest ring-1 ring-ink/10"
            />
          </div>
          <div className="flex items-center gap-4">
            <button type="submit" disabled={busy || code.length !== 6} className="h-11 rounded-full bg-ink px-6 text-sm font-semibold text-milk disabled:opacity-50">
              {busy ? "Signing in…" : "Sign me in"}
            </button>
            <button type="button" onClick={() => setStep("phone")} className="text-sm underline underline-offset-2">
              Use a different number
            </button>
          </div>
        </form>
      )}

      {problem === null ? null : (
        <p role="alert" className="mt-5 rounded-2xl bg-milk px-4 py-3 text-sm text-mocha">
          {problem}
        </p>
      )}

      <p className="mt-10 text-xs text-ink/60">
        You can order without signing in, as a guest. Signing in keeps your past orders, your saved addresses, and a one-tap way to order the same again.
      </p>
    </>
  );
}
