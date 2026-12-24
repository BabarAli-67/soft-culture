"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";

/**
 * False while the hero (#top) is still on screen, true once it has scrolled past
 * — and true at once on a page that has no hero. The header reads it to turn
 * from transparent to solid without touching the frozen hero or page.tsx.
 *
 * The built HTML is the same for every visitor, so it always starts transparent
 * and the browser decides from there.
 */
export function useHeroPassed(): boolean {
  const passed = useRef(false);

  const subscribe = useCallback((onChange: () => void) => {
    const hero = document.querySelector("#top");
    if (!hero) {
      passed.current = true;
      onChange();
      return () => undefined;
    }
    // The hero is several screens tall, so it stops intersecting exactly when its
    // last pixel leaves the top of the window.
    const observer = new IntersectionObserver(
      ([entry]) => {
        const now = !entry?.isIntersecting;
        if (now === passed.current) return;
        passed.current = now;
        onChange();
      },
      { threshold: 0 },
    );
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  return useSyncExternalStore(
    subscribe,
    () => passed.current,
    () => false,
  );
}
