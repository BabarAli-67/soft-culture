"use client";

import { codeProblem, tidyCode } from "@sc/shared";
import { useState } from "react";
import { useCart } from "@/lib/cart/store";

/**
 * Where a discount code is typed.
 *
 * It holds the code and nothing else. What a code is worth is never worked
 * out here: the cart has no idea whether a code exists, and showing a discount
 * in a browser would mean nothing anyway. The server prices it at checkout and
 * prices it again when the order is placed, and that second answer is what the
 * customer pays.
 *
 * Spaces and capitals are tidied away as they type, so "save 20" and "SAVE20"
 * are the same code and nobody is told their code is wrong for a stray space.
 */
export function CouponField() {
  const held = useCart((state) => state.couponCode);
  const setCoupon = useCart((state) => state.setCoupon);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const apply = () => {
    const code = tidyCode(typed);
    const wrong = codeProblem(code);
    if (wrong !== null) {
      setProblem(wrong === "TOO_SHORT" ? "That code is too short." : wrong === "TOO_LONG" ? "That code is too long." : "A code is letters and numbers only.");
      return;
    }
    setProblem(null);
    setCoupon(code);
    setTyped("");
  };

  if (held !== null) {
    return (
      <div className="mb-4">
        <p className="eyebrow mb-2 block text-bark">Coupon</p>
        <div className="flex items-center justify-between gap-2 rounded-full bg-milk px-4 py-2.5 ring-1 ring-ink/10">
          <span className="font-mono text-sm tracking-wide text-ink">{held}</span>
          <button type="button" onClick={() => setCoupon(null)} className="text-sm underline underline-offset-2 hover:text-mocha">
            Take it off
          </button>
        </div>
        <p className="mt-2 text-xs text-ink/60">Checked at checkout, where you will see what it takes off.</p>
      </div>
    );
  }

  return (
    <div className="mb-4">
      <label htmlFor="sc-coupon" className="eyebrow mb-2 block text-bark">
        Coupon
      </label>
      <div className="flex gap-2">
        <input
          id="sc-coupon"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setProblem(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              apply();
            }
          }}
          placeholder="Your code"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          aria-describedby={problem === null ? undefined : "sc-coupon-problem"}
          aria-invalid={problem === null ? undefined : true}
          className="h-11 flex-1 rounded-full bg-milk px-4 font-mono tracking-wide text-ink ring-1 ring-ink/10 placeholder:font-sans placeholder:tracking-normal placeholder:text-ink/60"
        />
        <button
          type="button"
          onClick={apply}
          disabled={tidyCode(typed).length === 0}
          className="h-11 rounded-full bg-ink px-5 text-sm font-semibold text-milk disabled:cursor-not-allowed disabled:opacity-50"
        >
          Use it
        </button>
      </div>
      {problem === null ? null : (
        <p id="sc-coupon-problem" role="alert" className="mt-2 text-sm text-mocha">
          {problem}
        </p>
      )}
    </div>
  );
}
