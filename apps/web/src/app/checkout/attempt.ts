import type { OrderCreateInput } from "@sc/shared";
import { useSyncExternalStore } from "react";
import type { Problem } from "./api";

/**
 * An order that has been sent and not yet answered. It is kept until a real
 * answer arrives, so that a retry — even after a reload — sends the very same
 * request under the same key, and the API returns the order it already made
 * instead of making another.
 */
export interface Attempt {
  key: string;
  body: OrderCreateInput;
  at: number;
}

const STORE = "sc.checkout.attempt";
/** The API forgets a key after 24 hours; after that a retry would be a new order. */
const LIFETIME = 23 * 60 * 60 * 1_000;

const listeners = new Set<() => void>();
/** Used when the browser refuses storage. A reload then loses it. */
let memory: string | null = null;

function read(): string | null {
  try {
    return window.sessionStorage.getItem(STORE) ?? memory;
  } catch {
    return memory;
  }
}

function write(value: string | null): void {
  memory = value;
  try {
    if (value === null) window.sessionStorage.removeItem(STORE);
    else window.sessionStorage.setItem(STORE, value);
  } catch {
    // `memory` has it.
  }
  for (const listener of listeners) listener();
}

export function parseAttempt(held: string | null, now: number): Attempt | null {
  if (!held) return null;
  try {
    const attempt = JSON.parse(held) as Partial<Attempt> | null;
    if (typeof attempt?.key !== "string" || typeof attempt.at !== "number" || !attempt.body) return null;
    return now - attempt.at < LIFETIME ? (attempt as Attempt) : null;
  } catch {
    return null;
  }
}

/** `crypto.randomUUID` is missing on plain http, such as a phone on the office network. */
export function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

export const releaseAttempt = () => write(null);

/**
 * Whether this refusal means that no order was made. A rate limit does not: the
 * order may exist from an earlier try whose answer was lost.
 */
export const isFinal = ({ status }: Problem): boolean => status === 503 || (status < 500 && status !== 429);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The last answer, because React needs the same object while nothing has changed. */
let latest: { held: string | null; attempt: Attempt | null } = { held: null, attempt: null };

function current(): Attempt | null {
  const held = read();
  if (held !== latest.held) latest = { held, attempt: parseAttempt(held, Date.now()) };
  return latest.attempt;
}

export const useHeldAttempt = (): Attempt | null => useSyncExternalStore(subscribe, current, () => null);

/**
 * Null while an earlier attempt has no answer yet. Replacing that one would lose
 * its key, and the retry would then be a second order: a double click did this.
 */
export function holdAttempt(body: OrderCreateInput): Attempt | null {
  if (current()) return null;
  const attempt = { key: newKey(), body, at: Date.now() };
  write(JSON.stringify(attempt));
  return attempt;
}
