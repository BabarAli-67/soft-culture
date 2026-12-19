"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

/**
 * The page's single Checkout CTA.
 * Phase 2: replace `onCheckout` with navigation to the cart/checkout route
 * (or a server action that creates a checkout session). Until then it
 * explains, accessibly, that ordering opens soon.
 */
export function CheckoutButton() {
  const [notice, setNotice] = useState(false);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(false), 4200);
    return () => clearTimeout(t);
  }, [notice]);

  const onCheckout = () => {
    // TODO(phase-2): router.push("/checkout")
    setNotice(true);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onCheckout}
        className="btn btn-primary h-12 shrink-0 px-7"
        aria-describedby="checkout-status"
        title="Go to checkout"
      >
        Checkout
        <span aria-hidden>→</span>
      </button>
      <p id="checkout-status" role="status" aria-live="polite" className="sr-only">
        {notice ? "Online checkout opens soon. Cart and ordering arrive in the next release." : ""}
      </p>
      <AnimatePresence>
        {notice && (
          <motion.div
            aria-hidden
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="absolute bottom-[calc(100%+14px)] right-0 w-72 rounded-2xl bg-crema p-4 text-left text-sm text-ink shadow-[0_20px_50px_-20px_rgb(0_0_0/0.5)]"
          >
            <p className="font-display font-extrabold uppercase">Checkout is brewing.</p>
            <p className="mt-1 text-ink/70">Cart and online ordering pour in with our next release.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
