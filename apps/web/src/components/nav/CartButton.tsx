"use client";

import { motion } from "motion/react";
import { openCart } from "@/components/cart/drawer-state";
import { useCartCount } from "@/lib/cart/hooks";

/** The cart and how full it is. The count appears only once the browser has it. */
export function CartButton({ className = "" }: { className?: string }) {
  const count = useCartCount() ?? 0;

  return (
    <button
      type="button"
      onClick={openCart}
      title="Your cart"
      aria-label={count > 0 ? `Your cart, ${count} ${count === 1 ? "item" : "items"}` : "Your cart, empty"}
      className={`pointer-events-auto relative inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-current/10 ${className}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M3 5h2.2l2.1 10.2a2 2 0 0 0 2 1.6h7.1a2 2 0 0 0 2-1.55L20 8H6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="10" cy="20" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="17" cy="20" r="1.3" fill="currentColor" stroke="none" />
      </svg>
      {count > 0 && (
        /* `key` on the count makes each new number a new element, so the badge
           gives a small bump whenever a drink is added. */
        <motion.span
          key={count}
          aria-hidden
          initial={{ scale: 0.6 }}
          animate={{ scale: [1.35, 1] }}
          transition={{ duration: 0.34, ease: "easeOut" }}
          className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-caramel px-1 text-center text-[11px] font-bold leading-5 text-espresso"
        >
          {count > 9 ? "9+" : count}
        </motion.span>
      )}
    </button>
  );
}
