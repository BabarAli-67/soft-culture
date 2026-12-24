"use client";

import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useRef, useState } from "react";
import type { FeaturedCategory } from "./featured";
import { ProductCard } from "./ProductCard";

/**
 * The category tabs and the cards under them. A proper tablist: arrow keys and
 * Home/End move between tabs, and only the open tab is in the tab order.
 */
export function MenuTabs({ categories }: { categories: FeaturedCategory[] }) {
  const [open, setOpen] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = categories[open] ?? categories[0];
  if (!current) return null;

  const go = (to: number) => {
    const next = (to + categories.length) % categories.length;
    setOpen(next);
    tabs.current[next]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const moves: Record<string, number> = { ArrowRight: open + 1, ArrowLeft: open - 1, Home: 0, End: categories.length - 1 };
    const to = moves[event.key];
    if (to === undefined) return;
    event.preventDefault();
    go(to);
  };

  return (
    <LayoutGroup>
      <div
        role="tablist"
        aria-label="Menu categories"
        onKeyDown={onKeyDown}
        className="-mx-5 mt-12 flex gap-2 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {categories.map((category, index) => {
          const on = index === open;
          return (
            <button
              key={category.id}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`tab-${category.slug}`}
              aria-selected={on}
              aria-controls={`panel-${category.slug}`}
              tabIndex={on ? 0 : -1}
              onClick={() => setOpen(index)}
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
              <span className="relative">{category.name}</span>
            </button>
          );
        })}
      </div>

      <motion.div
        layout
        role="tabpanel"
        id={`panel-${current.slug}`}
        aria-labelledby={`tab-${current.slug}`}
        className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {current.products.map((product, index) => (
            <ProductCard key={product.id} product={product} index={index} />
          ))}
        </AnimatePresence>
      </motion.div>
    </LayoutGroup>
  );
}
