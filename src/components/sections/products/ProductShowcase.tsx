"use client";

import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useMemo, useState } from "react";
import { CATEGORIES, formatPrice, PRODUCTS, type Category } from "@/content/products";
import { StampText } from "@/components/motion/StampText";
import { ProductCard } from "./ProductCard";
import { CheckoutButton } from "./CheckoutButton";

type Filter = "All" | Category;
const FILTERS: Filter[] = ["All", ...CATEGORIES];

/**
 * Featured menu. Phase 1 = browse only: category filter is local UI state,
 * and there is exactly one Checkout CTA (cart + order placement land in Phase 2).
 */
export function ProductShowcase() {
  const [filter, setFilter] = useState<Filter>("All");
  const visible = useMemo(
    () => (filter === "All" ? PRODUCTS : PRODUCTS.filter((p) => p.category === filter)),
    [filter],
  );
  const from = Math.min(...PRODUCTS.map((p) => p.price));

  return (
    <section id="menu" aria-labelledby="menu-title" className="relative bg-crema pb-10 pt-28 text-ink lg:pt-40">
      <div className="mx-auto max-w-[96rem] px-5 sm:px-10 lg:px-16">
        <header className="grid gap-10 lg:grid-cols-[1.4fr_1fr] lg:items-end">
          <div>
            <p className="eyebrow mb-6 text-bark">04 — The Menu</p>
            <StampText
              text="Choose your / *soft* _spot._"
              className="display text-giant"
              accentClassName="text-caramel"
              serifClassName="serif-accent text-bark"
            />
            <h2 id="menu-title" className="sr-only">
              The menu — choose your soft spot
            </h2>
          </div>
          <p className="max-w-md text-lg leading-relaxed text-ink/70">
            Roasted beans to take home and the bar&apos;s most-poured glasses. Everything is made to order — pick a
            category or browse the lot.
          </p>
        </header>

        {/* filter pills */}
        <LayoutGroup>
          <div
            role="group"
            aria-label="Filter the menu by category"
            className="-mx-5 mt-12 flex gap-2 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
          >
            {FILTERS.map((f) => {
              const on = f === filter;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(f)}
                  className={`relative shrink-0 rounded-full px-5 py-2.5 text-sm font-bold transition-colors duration-300 ${
                    on ? "text-crema" : "text-ink/70 ring-1 ring-ink/15 hover:text-ink hover:ring-ink/40"
                  }`}
                >
                  {on && (
                    <motion.span
                      layoutId="filter-pill"
                      className="absolute inset-0 rounded-full bg-ink"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    />
                  )}
                  <span className="relative">{f}</span>
                </button>
              );
            })}
          </div>

          <motion.div layout className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
            <AnimatePresence mode="popLayout" initial={false}>
              {visible.map((p) => (
                <ProductCard key={p.id} product={p} index={PRODUCTS.indexOf(p)} />
              ))}
            </AnimatePresence>
          </motion.div>
        </LayoutGroup>

        {/* single checkout CTA */}
        <div className="sticky bottom-4 z-30 mt-12 sm:bottom-6">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 rounded-full bg-ink/95 py-2.5 pl-6 pr-2.5 text-crema shadow-[0_24px_60px_-20px_rgb(20_14_10/0.7)] backdrop-blur-md">
            <p className="min-w-0 text-sm">
              <span className="font-display font-extrabold uppercase">{PRODUCTS.length} pours</span>
              <span className="text-crema/60"> · from {formatPrice(from)}</span>
            </p>
            <CheckoutButton />
          </div>
        </div>
      </div>
    </section>
  );
}
