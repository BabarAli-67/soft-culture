import type { KdsTicket } from "@sc/shared";

/** How a ticket's timer looks: fine, amber at the target, red at half as long again. */
export type Tone = "fresh" | "late" | "very-late";

export interface Age {
  /** Whole minutes since the kitchen's clock started on this ticket. */
  minutes: number;
  tone: Tone;
}

/**
 * A new ticket is aged from when the order came in; one being made is aged
 * from when somebody started it, which is what the kitchen actually promised.
 */
export function ageOf(ticket: KdsTicket, now: number, prepTargetMinutes: number): Age {
  const from = Date.parse(ticket.startedAt ?? ticket.placedAt);
  const minutes = Math.max(0, Math.floor((now - from) / 60_000));
  const target = Math.max(1, prepTargetMinutes);
  return { minutes, tone: minutes >= target * 1.5 ? "very-late" : minutes >= target ? "late" : "fresh" };
}

/** Minutes and seconds, so a rush can be read at a glance from across the counter. */
export function clockFace(from: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(from)) / 1_000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
