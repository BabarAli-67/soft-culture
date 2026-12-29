"use client";

import type { KdsColumn, KdsTapResponse, KdsTicket } from "@sc/shared";
import { KDS_COLUMNS, UNDO_SECONDS } from "@sc/shared";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/lib/session";
import { ageOf, clockFace } from "./age";
import { Chime } from "./chime";
import { Ticket } from "./Ticket";
import { useBoard } from "./useBoard";
import { useWakeLock } from "./useWakeLock";

const COLUMN_WORDS: Record<KdsColumn, string> = { PLACED: "New", PREPARING: "Being made", READY: "Ready" };

/** What can still be taken back, and for how long. */
interface Undo {
  code: string;
  words: string;
  until: number;
}

export function KdsBoard() {
  const { authAsk } = useSession();
  const { board, link, error, resync } = useBoard();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [sound, setSound] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const chime = useRef<Chime | null>(null);
  const known = useRef<Set<string> | null>(null);
  const awake = useWakeLock(true);

  // One clock for the whole board, rather than one per ticket.
  useEffect(() => {
    const beat = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(beat);
  }, []);

  useEffect(() => {
    const maker = chime.current;
    return () => maker?.close();
  }, []);

  // A sound for anything the kitchen has not seen before.
  useEffect(() => {
    if (!board) return;
    const codes = new Set(board.tickets.filter((ticket) => ticket.status === "PLACED").map((ticket) => ticket.code));
    const before = known.current;
    known.current = codes;
    if (before === null) return; // The first load is not news.
    for (const code of codes) {
      if (!before.has(code)) {
        chime.current?.play();
        break;
      }
    }
  }, [board]);

  // The offer to take a tap back fades on its own: the clock above already
  // redraws every second, so nothing has to be switched off by hand.
  const offer = undo !== null && undo.until > now ? undo : null;

  const tap = useCallback(
    async (ticket: KdsTicket) => {
      if (busy !== null) return;
      setBusy(ticket.code);
      setProblem(null);
      try {
        const answer = await authAsk<KdsTapResponse>(`/admin/kds/${ticket.code}/advance`, { method: "POST", body: { from: ticket.status } });
        const where = answer.ticket === null ? "handed over" : COLUMN_WORDS[answer.ticket.status].toLowerCase();
        setUndo({ code: ticket.code, words: `${ticket.code} — ${where}`, until: Date.now() + UNDO_SECONDS * 1_000 });
        resync();
      } catch (failure) {
        setProblem(failure instanceof Error ? failure.message : "That tap did not go through.");
        resync();
      } finally {
        setBusy(null);
      }
    },
    [authAsk, busy, resync],
  );

  const takeBack = useCallback(async () => {
    if (offer === null) return;
    const code = offer.code;
    setUndo(null);
    setBusy(code);
    try {
      await authAsk<KdsTapResponse>(`/admin/kds/${code}/undo`, { method: "POST" });
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : "That could not be taken back.");
    } finally {
      setBusy(null);
      resync();
    }
  }, [authAsk, resync, offer]);

  const switchSoundOn = useCallback(async () => {
    chime.current ??= new Chime();
    const on = await chime.current.enable();
    setSound(on);
    if (on) chime.current.play();
  }, []);

  // Worked out once per second for the whole board, then handed to each ticket.
  const columns = useMemo(() => {
    const target = board?.prepTargetMinutes ?? 12;
    const sorted: Record<KdsColumn, { ticket: KdsTicket; tone: ReturnType<typeof ageOf>["tone"]; face: string }[]> = {
      PLACED: [],
      PREPARING: [],
      READY: [],
    };
    for (const ticket of board?.tickets ?? []) {
      sorted[ticket.status].push({
        ticket,
        tone: ageOf(ticket, now, target).tone,
        face: clockFace(ticket.startedAt ?? ticket.placedAt, now),
      });
    }
    return sorted;
  }, [board, now]);

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Kitchen</h1>
          <p className="text-base text-stone-600">
            {board === null ? "Reading the board…" : `${board.tickets.length} on the board · telling customers about ${board.busyEtaMinutes} minutes`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {sound ? (
            <p className="text-base text-stone-600">Sound is on</p>
          ) : (
            <button
              type="button"
              onClick={() => void switchSoundOn()}
              className="min-h-14 rounded-lg border-2 border-stone-900 px-5 text-lg font-semibold"
            >
              Turn the sound on
            </button>
          )}
          <Link href="/" className="min-h-14 rounded-lg px-4 text-lg font-medium underline underline-offset-4 leading-[3.5rem]">
            Leave
          </Link>
        </div>
      </header>

      {link === "live" ? null : (
        <p role="alert" className="rounded-lg border-2 border-amber-600 bg-amber-100 px-4 py-3 text-lg font-semibold text-amber-900">
          {link === "offline" ? "No network. The board is not updating." : "Reconnecting… the board may be a moment behind."}
        </p>
      )}

      {error === null && problem === null ? null : (
        <p role="alert" className="rounded-lg border-2 border-rose-600 bg-rose-100 px-4 py-3 text-lg font-semibold text-rose-900">
          {problem ?? error}
        </p>
      )}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-3">
        {KDS_COLUMNS.map((column) => (
          // Each column scrolls by itself, so the heading and the undo button
          // never slide off the top or the bottom during a rush.
          <section key={column} aria-labelledby={`column-${column}`} className="flex min-h-0 flex-col rounded-xl bg-stone-100 p-3">
            <h2 id={`column-${column}`} className="mb-3 text-xl font-bold uppercase tracking-wide text-stone-700">
              {COLUMN_WORDS[column]} <span className="tabular-nums text-stone-500">({columns[column].length})</span>
            </h2>
            {columns[column].length === 0 ? (
              <p className="px-1 text-base text-stone-500">Nothing here.</p>
            ) : (
              <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                {columns[column].map(({ ticket, tone, face }) => (
                  <Ticket key={ticket.code} ticket={ticket} tone={tone} face={face} busy={busy === ticket.code} onTap={(moved) => void tap(moved)} />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <footer className="flex min-h-6 items-center text-sm text-stone-500">
        {awake === "unsupported" ? "This tablet will not let the screen be kept awake." : awake === "held" ? "The screen is being kept awake." : ""}
      </footer>

      {offer === null ? null : (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-xl bg-stone-900 px-5 py-3 text-white shadow-lg"
        >
          <span className="text-lg">{offer.words}</span>
          <button type="button" onClick={() => void takeBack()} className="min-h-14 rounded-lg bg-white px-6 text-lg font-bold text-stone-900">
            Undo ({Math.max(0, Math.ceil((offer.until - now) / 1_000))})
          </button>
        </div>
      )}
    </div>
  );
}
