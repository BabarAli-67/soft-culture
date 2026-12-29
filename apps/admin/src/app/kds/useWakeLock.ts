"use client";

import { useEffect, useState } from "react";

/**
 * Keeps the tablet from going dark while the board is open. Not every browser
 * allows it, and the screen says so rather than pretending. The lock is lost
 * whenever the tab is hidden, so it is taken again when the tab comes back.
 */
export type Awake = "held" | "not-held" | "unsupported";

const supported = () => typeof navigator !== "undefined" && "wakeLock" in navigator;

export function useWakeLock(wanted: boolean): Awake {
  const [state, setState] = useState<Awake>(() => (supported() ? "not-held" : "unsupported"));

  useEffect(() => {
    if (!wanted || !supported()) return;

    let lock: WakeLockSentinel | null = null;
    let live = true;

    const take = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (!live) return void lock.release();
        lock.addEventListener("release", () => setState("not-held"));
        setState("held");
      } catch {
        // Refused: a battery saver, or the tablet simply says no.
        setState("not-held");
      }
    };

    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, [wanted]);

  return state;
}
