"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/lib/session";

/** What was asked for, and what came back. Kept together so the two never disagree. */
interface Answer<T> {
  key: string;
  value: T | null;
  error: string | null;
}

export const words = (problem: unknown, fallback: string): string => (problem instanceof Error ? problem.message : fallback);

/**
 * Reads one thing from the API and keeps it fresh. The last answer stays on
 * screen while the next is read, so a list does not blink on every keystroke.
 */
export function useRead<T>(path: string | null, missed: string): {
  value: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
  set: (value: T) => void;
} {
  const { authAsk, status } = useSession();
  const [tick, setTick] = useState(0);
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  const key = `${tick}|${path ?? ""}`;

  useEffect(() => {
    if (path === null || status !== "in") return;
    const stop = new AbortController();
    void (async () => {
      try {
        const value = await authAsk<T>(path, { signal: stop.signal });
        if (!stop.signal.aborted) setAnswer({ key, value, error: null });
      } catch (problem) {
        if (!stop.signal.aborted) setAnswer({ key, value: null, error: words(problem, missed) });
      }
    })();
    return () => stop.abort();
  }, [authAsk, path, status, key, missed]);

  const current = answer !== null && answer.key.endsWith(`|${path ?? ""}`) ? answer : null;

  return {
    value: current?.value ?? null,
    error: current?.error ?? null,
    loading: path !== null && (answer === null || answer.key !== key),
    reload: useCallback(() => setTick((count) => count + 1), []),
    set: useCallback((value: T) => setAnswer({ key: `${tick}|${path ?? ""}`, value, error: null }), [tick, path]),
  };
}

/** Rupees on screen, paisa underneath: the API never sees a decimal point. */
export const rupees = (paisa: number): string => (paisa / 100).toFixed(2);
export const paisaOf = (rupees: string): number => Math.round(Number(rupees) * 100);
