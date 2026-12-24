"use client";

import { usePathname } from "next/navigation";
import { isModalOpen } from "@/components/product/modal-state";
import { useEffect, useRef } from "react";
import { useLenis } from "@/components/motion/SmoothScroll";
import { ScrollTrigger } from "@/lib/gsap";

/**
 * Puts a new page at the top. Lenis keeps its own scroll position, so after a
 * client-side navigation it would otherwise carry the last page's offset over
 * and the hero would start mid-film (AC-2.3-5). Rendered by the header, which
 * every page shows; renders nothing itself.
 */
export function RouteScrollReset() {
  const pathname = usePathname();
  const lenis = useLenis();
  const first = useRef(true);

  useEffect(() => {
    // Not on arrival: a visitor who opens /menu#teas, or comes back to a page
    // the browser remembers, should keep the position they asked for.
    if (first.current) {
      first.current = false;
      return;
    }
    if (window.location.hash) return;

    // On the next frame, by which time every effect of this navigation has run
    // — this one sits in the header, above the slot the modal mounts into, so
    // it cannot ask any sooner. The new page brings its own pinned sections and
    // ScrollTrigger still holds the old page's measurements, so it is measured
    // again here too; without that the hero opens part-way through its film.
    const frame = requestAnimationFrame(() => {
      // A product modal changes the address without changing the page beneath
      // it: the scroll position and the hero stay exactly as they were.
      if (isModalOpen()) return;
      if (lenis) lenis.scrollTo(0, { immediate: true });
      else window.scrollTo(0, 0);
      ScrollTrigger.refresh();
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, lenis]);

  return null;
}
