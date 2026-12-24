"use client";

import { useEffect, useRef, useState } from "react";
import { isModalOpen } from "@/components/product/modal-state";
import type { MenuSection } from "./filters";

/** The header plus this rail, so a section never lands underneath them. */
const STUCK_HEIGHT = 152;

/**
 * The category rail: sticky under the header, scrolls sideways on small screens,
 * and follows the page — the category you are reading is the one lit up, and it
 * is written into the address bar so the link you share lands in the same place.
 */
export function CategoryRail({ sections, current }: { sections: MenuSection[]; current: string }) {
  const [active, setActive] = useState(current || sections[0]?.slug || "");
  const rail = useRef<HTMLUListElement>(null);

  useEffect(() => {
    // The whole section, not just its heading: a heading scrolls out of sight
    // the moment you start reading under it.
    const blocks = sections
      .map(({ slug }) => document.getElementById(`sec-${slug}`))
      .filter((node): node is HTMLElement => node !== null);
    if (blocks.length === 0) return;

    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) seen.set(entry.target.id, entry.isIntersecting);
        // The first section still on screen is the one being read.
        const top = blocks.find((block) => seen.get(block.id));
        if (top) setActive(top.id.replace("sec-", ""));
      },
      { rootMargin: `-${STUCK_HEIGHT}px 0px -60% 0px`, threshold: 0 },
    );
    for (const block of blocks) observer.observe(block);
    return () => observer.disconnect();
  }, [sections]);

  useEffect(() => {
    // Keep the lit chip in view on a phone, where the rail scrolls sideways.
    // Only the rail moves: scrollIntoView would drag the page with it and undo
    // the jump a reader just asked for.
    const list = rail.current;
    const chip = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (list && chip) list.scrollLeft = chip.offsetLeft - (list.clientWidth - chip.clientWidth) / 2;
    // Once the reader settles on a category, not at every boundary they pass.
    // Next treats a replaceState as a navigation of its own, and one landing in
    // the same tick as a click can swallow it.
    const timer = setTimeout(() => {
      // A product modal sits on its own address over this page. Rewriting it
      // from underneath would pull the router out from under the modal.
      if (isModalOpen()) return;
      const url = new URL(window.location.href);
      if (active) url.searchParams.set("cat", active);
      else url.searchParams.delete("cat");
      // Straight to the address bar: asking the router would re-render the page
      // from the server on every category the reader scrolls past.
      if (url.href !== window.location.href) window.history.replaceState(null, "", url);
    }, 250);
    return () => clearTimeout(timer);
  }, [active]);

  const jump = (event: React.MouseEvent<HTMLAnchorElement>, slug: string) => {
    const target = document.getElementById(`cat-${slug}`);
    if (!target) return;
    event.preventDefault();
    // Lenis listens for anchor clicks on the document with a zero offset, which
    // would park the heading under the sticky rail. Keep the click to ourselves.
    event.stopPropagation();

    setActive(slug);
    // Land the heading clear of the header and the rail, not under them.
    const top = target.getBoundingClientRect().top + window.scrollY - STUCK_HEIGHT;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top, behavior: calm ? "instant" : "smooth" });
  };

  return (
    <div className="sticky top-20 z-30 -mx-5 border-b border-ink/10 bg-crema/95 px-5 py-3 backdrop-blur sm:-mx-10 sm:px-10 lg:-mx-16 lg:px-16">
      <nav aria-label="Menu categories">
        {/* The only scroller of its own on the page, so the only one Lenis skips. */}
        <ul ref={rail} data-lenis-prevent className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
          {sections.map((section) => {
            const on = section.slug === active;
            return (
              <li key={section.id}>
                <a
                  href={`#cat-${section.slug}`}
                  aria-current={on}
                  onClick={(event) => jump(event, section.slug)}
                  className={`block shrink-0 rounded-full px-5 py-2.5 text-sm font-bold transition-colors duration-300 ${
                    on ? "bg-ink text-crema" : "text-ink/70 ring-1 ring-ink/15 hover:text-ink hover:ring-ink/40"
                  }`}
                >
                  {section.name}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
