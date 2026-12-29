import type { StandardSchemaV1 } from "@standard-schema/spec";
import { apiOrigin } from "@/lib/env";

/** A refusal body (RFC 7807) as every Soft Culture endpoint returns on an error. */
export interface AccountProblem {
  status: number;
  title?: string;
  detail?: string;
  code?: string;
}

export type AccountAnswer<T> = { ok: true; value: T } | { ok: false; problem: AccountProblem };

const TIMEOUT = 20_000;
const url = (path: string) => new URL(`/v1${path}`, apiOrigin());

async function ask<T extends StandardSchemaV1>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  body: unknown,
  schema: T | null,
): Promise<AccountAnswer<StandardSchemaV1.InferOutput<T>>> {
  const response = await fetch(url(path), {
    method,
    // The sign-in cookie: on cross-host setups, credentials are only sent when this is asked for.
    credentials: "include",
    headers: {
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (response.headers.get("content-type")?.includes("application/problem+json")) {
    return { ok: false, problem: (await response.json()) as AccountProblem };
  }
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`);
  if (response.status === 204 || schema === null) return { ok: true, value: undefined as never };
  const data = await response.json();
  const parsed = await schema["~standard"].validate(data);
  if (parsed.issues) throw new Error(`${method} ${path}: the answer does not match the contract`);
  return { ok: true, value: parsed.value };
}

export const getMe = <T extends StandardSchemaV1>(path: string, schema: T) => ask("GET", path, undefined, schema);
export const postMe = <T extends StandardSchemaV1>(path: string, body: unknown, schema: T | null) =>
  ask("POST", path, body, schema);
export const delMe = <T extends StandardSchemaV1>(path: string, schema: T) => ask("DELETE", path, undefined, schema);

/** A one-line reason for the customer when the API refuses. */
export function why(problem: AccountProblem, fallback: string): string {
  if (problem.status === 401) return "Please sign in.";
  return problem.detail ?? problem.title ?? fallback;
}
