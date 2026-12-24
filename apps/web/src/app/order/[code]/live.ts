"use client";

import { useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";
import { orderUpdateSchema } from "@sc/shared";
import { apiOrigin } from "@/lib/env";

/** Asked for again while a live connection cannot be made. */
export const POLL_MS = 15_000;
/** A new pass is fetched this long before the old one runs out. */
export const RENEW_BEFORE_MS = 60_000;
/** The gaps between tries, growing, then holding. Socket.IO adds a little jitter. */
export const FIRST_RETRY_MS = 1_000;
export const LAST_RETRY_MS = 30_000;

interface Live {
  /** The order being watched. */
  code: string;
  /** The pass from the last answer, and when it stops working. */
  token: string | null;
  tokenExpiresAt: string | null;
  /** Fetches the whole state again. The page never patches itself from a message. */
  refresh: () => void;
}

/**
 * Keeps the order page up to date.
 *
 * Every message only says "something moved", so the page always asks for the whole
 * state again: a message that never arrived cannot leave the page showing the wrong
 * thing. While no live connection can be made — a network that blocks them, or the
 * API being away — it asks every 15 seconds instead, and keeps trying to connect
 * with growing gaps in between.
 */
export function useLiveOrder({ code, token, tokenExpiresAt, refresh }: Live): void {
  // Kept in refs so one connection lasts across renders: the newest pass is read
  // when it is needed, which is on connecting and on every reconnection.
  const again = useRef(refresh);
  const pass = useRef(token);
  const open = token !== null;

  // Before the connection below is made or remade, and after every render since.
  useEffect(() => {
    again.current = refresh;
    pass.current = token;
  });

  useEffect(() => {
    if (!open) return;
    let socket: Socket | null = null;
    let polling: number | undefined;

    const startPolling = () => {
      polling ??= window.setInterval(() => again.current(), POLL_MS);
    };
    const stopPolling = () => {
      if (polling !== undefined) window.clearInterval(polling);
      polling = undefined;
    };

    socket = io(`${apiOrigin()}/customer`, {
      // A function, so a reconnection uses the newest pass and not a stale one.
      auth: (send: (data: { token: string | null }) => void) => send({ token: pass.current }),
      // Long-polling as well: some networks block WebSockets but not plain requests.
      transports: ["websocket", "polling"],
      reconnectionDelay: FIRST_RETRY_MS,
      reconnectionDelayMax: LAST_RETRY_MS,
      timeout: 8_000,
    });

    socket.on("connect", stopPolling);
    // The page may have missed a change while it was away, so it starts over.
    socket.on("ready", () => again.current());
    socket.on("order:update", (payload: unknown) => {
      if (orderUpdateSchema.safeParse(payload).success) again.current();
    });
    // Refused, or the connection cannot be made at all: keep asking instead.
    socket.on("refused", startPolling);
    socket.on("connect_error", startPolling);
    socket.on("disconnect", startPolling);

    // Nothing has connected yet, so ask on a timer until something does.
    startPolling();

    return () => {
      stopPolling();
      socket?.off();
      socket?.close();
    };
  }, [code, open]);

  // A pass does not last forever. Asking again quietly brings back a fresh one.
  useEffect(() => {
    if (!tokenExpiresAt) return;
    const left = new Date(tokenExpiresAt).getTime() - Date.now() - RENEW_BEFORE_MS;
    const timer = window.setTimeout(() => again.current(), Math.max(1_000, left));
    return () => window.clearTimeout(timer);
  }, [tokenExpiresAt]);
}
