import type { StandardSchemaV1 } from "@standard-schema/spec";
import { apiOrigin } from "../env";

/** How long an answer may be reused, and which tag revalidates it early. */
export interface CachePolicy {
  revalidate: number;
  tags: string[];
}

/** The catalogue changes rarely and the admin API revalidates the tag on every edit. */
export const MENU_CACHE: CachePolicy = { revalidate: 60, tags: ["menu"] };

export interface ApiOptions {
  cache?: CachePolicy;
  query?: Record<string, string | undefined>;
  signal?: AbortSignal;
}

/** The API answered, but not with what the endpoint promises. */
export class ApiError extends Error {
  override readonly name = "ApiError";

  constructor(
    readonly path: string,
    readonly status: number,
    detail: string,
  ) {
    super(`GET ${path} failed: ${detail}`);
  }
}

/** A problem+json body (RFC 7807), as every Soft Culture endpoint returns on an error. */
interface Problem {
  title?: unknown;
  detail?: unknown;
}

function url(path: string, query: ApiOptions["query"]): string {
  const target = new URL(`/v1${path}`, apiOrigin());
  for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined) target.searchParams.set(key, value);
  return target.href;
}

/**
 * Reads one endpoint and parses it with its @sc/shared schema, so a field the API
 * renames can never reach a component. Throws ApiError; each caller decides what
 * a missing API means for its own part of the page.
 */
export async function apiGet<T extends StandardSchemaV1>(
  path: string,
  schema: T,
  { cache = MENU_CACHE, query, signal }: ApiOptions = {},
): Promise<StandardSchemaV1.InferOutput<T>> {
  const target = url(path, query);
  const response = await fetch(target, {
    headers: { accept: "application/json" },
    signal,
    next: { revalidate: cache.revalidate, tags: cache.tags },
  });

  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Problem | null;
    const said = [problem?.title, problem?.detail].filter((part) => typeof part === "string").join(": ");
    throw new ApiError(path, response.status, said || response.statusText);
  }

  const result = await schema["~standard"].validate(await response.json());
  if (result.issues) {
    const where = result.issues.map((issue) => (issue.path ?? []).join(".") || "(root)").join(", ");
    throw new ApiError(path, response.status, `the answer does not match the contract at ${where}`);
  }
  return result.value;
}
