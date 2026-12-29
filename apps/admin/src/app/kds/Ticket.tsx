"use client";

import type { KdsColumn, KdsTicket } from "@sc/shared";
import { memo } from "react";
import type { Tone } from "./age";

const TONES: Record<Tone, string> = {
  fresh: "border-stone-300 bg-white",
  late: "border-amber-500 bg-amber-50",
  "very-late": "border-rose-600 bg-rose-50",
};

const CLOCKS: Record<Tone, string> = {
  fresh: "text-stone-600",
  late: "text-amber-800",
  "very-late": "text-rose-800",
};

const NEXT: Record<KdsColumn, string> = {
  PLACED: "Start making",
  PREPARING: "Mark ready",
  READY: "Handed over",
};

/**
 * One ticket. Only redrawn when something about it changes — its status, its
 * minute or its colour — so a board of fifty does not redraw fifty times a
 * second just because a clock ticked.
 */
export const Ticket = memo(function Ticket({
  ticket,
  tone,
  face,
  busy,
  onTap,
}: {
  ticket: KdsTicket;
  tone: Tone;
  /** The timer as it reads now, worked out by the board. */
  face: string;
  busy: boolean;
  onTap: (ticket: KdsTicket) => void;
}) {
  const canTap = ticket.status !== "READY" || ticket.type === "PICKUP";

  return (
    <li className={`rounded-xl border-2 p-4 shadow-sm ${TONES[tone]}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-2xl font-bold tracking-tight">{ticket.code.replace("SC-", "")}</span>
        <span className={`text-2xl font-semibold tabular-nums ${CLOCKS[tone]}`} aria-label={`Waiting ${face}`}>
          {face}
        </span>
      </div>

      <p className="mt-0.5 text-base font-medium uppercase tracking-wide text-stone-600">{ticket.type === "DELIVERY" ? "Delivery" : "Pickup"}</p>

      <ul className="mt-3 space-y-2">
        {ticket.items.map((item, index) => (
          <li key={`${item.name}-${index}`} className="text-lg leading-snug">
            <span className="font-semibold">
              {item.qty} × {item.name}
            </span>
            {item.addOns.length === 0 ? null : <span className="block text-base text-stone-700">{item.addOns.join(", ")}</span>}
            {item.note === null ? null : <span className="block text-base font-medium text-rose-800">“{item.note}”</span>}
          </li>
        ))}
      </ul>

      {ticket.notes === null ? null : <p className="mt-2 text-base font-medium text-rose-800">“{ticket.notes}”</p>}

      {canTap ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => onTap(ticket)}
          // 56px tall at least, as a wet hand in a hurry needs.
          className="mt-4 min-h-14 w-full rounded-lg bg-stone-900 px-4 text-lg font-semibold text-white transition-opacity active:opacity-80 disabled:opacity-50"
        >
          {NEXT[ticket.status]}
        </button>
      ) : (
        <p className="mt-4 flex min-h-14 items-center justify-center rounded-lg border-2 border-dashed border-stone-300 px-4 text-base font-medium text-stone-600">
          Waiting for a rider
        </p>
      )}
    </li>
  );
});
