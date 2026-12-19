"use client";

import { useRef } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { SITE } from "@/content/site";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

/**
 * Fixed header. mix-blend-difference keeps it legible over the dark film,
 * the crema editorial and the espresso press without per-section theming.
 * Slides away on scroll-down, returns on scroll-up.
 */
export function SiteHeader() {
  const ref = useRef<HTMLElement>(null);

  useGSAP(() => {
    const el = ref.current;
    if (!el) return;
    const show = gsap.quickTo(el, "yPercent", { duration: 0.45, ease: "power3.out" });
    const st = ScrollTrigger.create({
      start: 0,
      end: "max",
      onUpdate: (self) => {
        if (self.scroll() < 120) return show(0);
        show(self.direction > 0 ? -110 : 0);
      },
    });
    return () => st.kill();
  });

  return (
    <header
      ref={ref}
      className="fixed inset-x-0 top-0 z-50 text-crema mix-blend-difference will-change-transform"
    >
      <a
        href="#menu"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded-full focus:bg-crema focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to menu
      </a>
      <div className="mx-auto flex h-20 max-w-[96rem] items-center justify-between px-5 sm:px-10 lg:px-16">
        <a href="#top" aria-label="Soft Culture — back to top" title="Soft Culture" className="block">
          <Wordmark variant="inline" aria-hidden="true" className="h-6 w-auto sm:h-7" />
        </a>
        <nav aria-label="Primary" className="flex items-center gap-1 sm:gap-2">
          <ul className="hidden items-center gap-1 md:flex">
            {SITE.nav.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="rounded-full px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-60"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
          <a
            href="#menu"
            className="ml-2 inline-flex h-11 items-center rounded-full border border-crema/70 px-5 text-sm font-bold transition-colors hover:bg-crema hover:text-espresso"
          >
            Order
          </a>
        </nav>
      </div>
    </header>
  );
}
