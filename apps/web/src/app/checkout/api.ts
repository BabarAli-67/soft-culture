import type { CartQuoteResponse } from "@sc/shared";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import { apiOrigin } from "@/lib/env";

/** The parts of a refusal (RFC 7807) the checkout acts on. */
export interface Problem {
  status: number;
  detail?: string;
  code?: string;
  nextOpenAt?: string;
  /** With TOTAL_CHANGED: the prices as they are now. */
  quote?: CartQuoteResponse;
  /** Drinks that cannot be made. `line` is the position in the lines that were sent. */
  unavailable?: { line: number; name?: string; detail?: string }[];
}

export type Answer<T> = { ok: true; value: T } | { ok: false; problem: Problem };

const TIMEOUT = 20_000;

/** Asks for JSON. Refusals come back the same way as from `post`. */
export async function get<T extends StandardSchemaV1>(
  path: string,
  query: Record<string, string>,
  schema: T,
  { signal }: { signal?: AbortSignal } = {},
): Promise<Answer<StandardSchemaV1.InferOutput<T>>> {
  const timeout = AbortSignal.timeout(TIMEOUT);
  const address = new URL(`/v1${path}`, apiOrigin());
  for (const [name, value] of Object.entries(query)) address.searchParams.set(name, value);
  const response = await fetch(address, {
    headers: { accept: "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (response.headers.get("content-type")?.includes("application/problem+json")) {
    return { ok: false, problem: (await response.json()) as Problem };
  }
  if (!response.ok) throw new Error(`GET ${path}: ${response.status}`);
  const result = await schema["~standard"].validate(await response.json());
  if (result.issues) throw new Error(`GET ${path}: the answer does not match the contract`);
  return { ok: true, value: result.value };
}

/**
 * Sends JSON and reads the answer. A refusal is returned, because the customer
 * can do something about it. It throws only when there is no answer to trust: the
 * connection dropped, or something other than our API replied. For an order that
 * means it may or may not have been made.
 */
export async function post<T extends StandardSchemaV1>(
  path: string,
  body: unknown,
  schema: T,
  { headers, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<Answer<StandardSchemaV1.InferOutput<T>>> {
  const timeout = AbortSignal.timeout(TIMEOUT);
  const response = await fetch(new URL(`/v1${path}`, apiOrigin()), {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (response.headers.get("content-type")?.includes("application/problem+json")) {
    return { ok: false, problem: (await response.json()) as Problem };
  }
  if (!response.ok) throw new Error(`POST ${path}: ${response.status}`);
  const result = await schema["~standard"].validate(await response.json());
  if (result.issues) throw new Error(`POST ${path}: the answer does not match the contract`);
  return { ok: true, value: result.value };
}
