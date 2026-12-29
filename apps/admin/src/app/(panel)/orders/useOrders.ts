"use client";

import type { AdminOrderDetail, AdminOrderListResponse } from "@sc/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL } from "@/lib/api";
import { useSession } from "@/lib/session";

/** What was asked for, and what came back. Kept together so the two never disagree. */
interface Answer<T> {
  key: string;
  value: T | null;
  error: string | null;
}

const problemWords = (problem: unknown, fallback: string) => (problem instanceof Error ? problem.message : fallback);

/** One page of the table, re-read whenever the filters or the live room say so. */
export function useOrderList(search: string): {
  page: AdminOrderListResponse | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
} {
  const { authAsk, status } = useSession();
  const [tick, setTick] = useState(0);
  const [answer, setAnswer] = useState<Answer<AdminOrderListResponse> | null>(null);
  const key = `${tick}|${search}`;

  useEffect(() => {
    if (status !== "in") return;
    const stop = new AbortController();
    void (async () => {
      try {
        const page = await authAsk<AdminOrderListResponse>(`/admin/orders?${search}`, { signal: stop.signal });
        if (!stop.signal.aborted) setAnswer({ key, value: page, error: null });
      } catch (problem) {
        if (!stop.signal.aborted) setAnswer({ key, value: null, error: problemWords(problem, "The list could not be loaded.") });
      }
    })();
    return () => stop.abort();
  }, [authAsk, search, status, key]);

  return {
    // The last page stays on screen while the next one is read, so the table does not blink.
    page: answer?.value ?? null,
    error: answer?.error ?? null,
    loading: answer === null || answer.key !== key,
    reload: useCallback(() => setTick((count) => count + 1), []),
  };
}

/** The whole of one order, for the panel that slides open. */
export function useOrderDetail(code: string | null): {
  order: AdminOrderDetail | null;
  error: string | null;
  setOrder: (order: AdminOrderDetail) => void;
  reload: () => void;
} {
  const { authAsk, status } = useSession();
  const [tick, setTick] = useState(0);
  const [answer, setAnswer] = useState<Answer<AdminOrderDetail> | null>(null);
  const key = `${tick}|${code ?? ""}`;

  useEffect(() => {
    if (code === null || status !== "in") return;
    const stop = new AbortController();
    void (async () => {
      try {
        const order = await authAsk<AdminOrderDetail>(`/admin/orders/${code}`, { signal: stop.signal });
        if (!stop.signal.aborted) setAnswer({ key, value: order, error: null });
      } catch (problem) {
        if (!stop.signal.aborted) setAnswer({ key, value: null, error: problemWords(problem, "That order could not be opened.") });
      }
    })();
    return () => stop.abort();
  }, [authAsk, code, status, key]);

  // Only ever the order that was asked for: a stale read is simply ignored.
  const current = answer !== null && answer.key.endsWith(`|${code ?? ""}`) ? answer : null;

  return {
    order: current?.value ?? null,
    error: current?.error ?? null,
    setOrder: useCallback((order: AdminOrderDetail) => setAnswer({ key: `${tick}|${order.code}`, value: order, error: null }), [tick]),
    reload: useCallback(() => setTick((count) => count + 1), []),
  };
}

/**
 * The staff room. One message says an order moved; the screen then reads the
 * list again, so a message that never arrived cannot leave it showing the past.
 */
export function useLiveOrders(onMoved: (code: string) => void): "off" | "on" {
  const { pass, status } = useSession();
  const [live, setLive] = useState<"off" | "on">("off");
  const handler = useRef(onMoved);

  useEffect(() => {
    handler.current = onMoved;
  });

  useEffect(() => {
    if (status !== "in") return;
    let socket: Socket | null = null;
    let wanted = true;

    void (async () => {
      const token = await pass();
      if (!wanted || token === null) return;
      socket = io(`${API_URL}/staff`, { auth: { token, branch: "main" }, transports: ["websocket"] });
      socket.on("ready", () => setLive("on"));
      socket.on("disconnect", () => setLive("off"));
      socket.on("order:update", (update: { code?: string }) => {
        if (typeof update?.code === "string") handler.current(update.code);
      });
    })();

    return () => {
      wanted = false;
      socket?.close();
    };
  }, [pass, status]);

  return live;
}
