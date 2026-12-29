"use client";

import type { KdsBoard } from "@sc/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL } from "@/lib/api";
import { useSession } from "@/lib/session";

export type Link = "live" | "reconnecting" | "offline";

/** How often the board reads itself again when the live link is down. */
const RETRY_MS = 10_000;
/** A slow read even when all is well: a screen left open all day stays honest. */
const SLOW_MS = 60_000;
/** Several changes at once become one read. */
const SETTLE_MS = 250;

const startingLink = (): Link => (typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "reconnecting");

/**
 * The board, kept up to date. The live room only ever says "something moved",
 * so the screen answers by reading the whole board again: a message that never
 * arrived, or sixty seconds with the network out, cannot leave the kitchen
 * looking at the past.
 */
export function useBoard(): {
  board: KdsBoard | null;
  link: Link;
  error: string | null;
  resync: () => void;
} {
  const { authAsk, pass, status } = useSession();
  const [board, setBoard] = useState<KdsBoard | null>(null);
  const [link, setLink] = useState<Link>(startingLink);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const settling = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Reads again in a moment, so a burst of changes costs one read, not ten. */
  const resync = useCallback(() => {
    if (settling.current !== null) clearTimeout(settling.current);
    settling.current = setTimeout(() => setTick((count) => count + 1), SETTLE_MS);
  }, []);

  // Every read of the whole board: the first one, and every one after a change.
  useEffect(() => {
    if (status !== "in") return;
    const stop = new AbortController();
    void (async () => {
      try {
        const fresh = await authAsk<KdsBoard>("/admin/kds/board", { signal: stop.signal });
        if (stop.signal.aborted) return;
        setBoard(fresh);
        setError(null);
      } catch (problem) {
        if (!stop.signal.aborted) setError(problem instanceof Error ? problem.message : "The board could not be read.");
      }
    })();
    return () => stop.abort();
  }, [authAsk, status, tick]);

  // The live room.
  useEffect(() => {
    if (status !== "in") return;
    let socket: Socket | null = null;
    let wanted = true;

    void (async () => {
      const token = await pass();
      if (!wanted || token === null) return;
      socket = io(`${API_URL}/staff`, { auth: { token, branch: "main" }, transports: ["websocket"] });
      socket.on("ready", () => {
        setLink("live");
        // Back after a gap: everything is read again before anything is believed.
        resync();
      });
      socket.on("order:update", resync);
      socket.on("disconnect", () => setLink("reconnecting"));
      socket.io.on("reconnect_attempt", () => setLink("reconnecting"));
    })();

    return () => {
      wanted = false;
      socket?.close();
      if (settling.current !== null) clearTimeout(settling.current);
    };
  }, [pass, status, resync]);

  // Something to lean on while the live link is down, and a slow heartbeat
  // when it is up, so a change the room never mentioned — the prep target, a
  // message that went missing — still reaches the screen within a minute.
  useEffect(() => {
    if (status !== "in") return;
    const beat = setInterval(() => setTick((count) => count + 1), link === "live" ? SLOW_MS : RETRY_MS);
    return () => clearInterval(beat);
  }, [status, link]);

  // What the tablet itself says about the network, which is quicker than a timeout.
  useEffect(() => {
    const offline = () => setLink("offline");
    const online = () => {
      setLink("reconnecting");
      resync();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [resync]);

  return { board, link, error, resync };
}
