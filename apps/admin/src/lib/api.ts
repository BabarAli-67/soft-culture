/** Where the API lives. Read at build time, so it is baked into the pages. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/** A problem+json answer, as the API's filter writes it. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Ask {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** The access pass. Left off for signing in and renewing. */
  token?: string | null;
  /** Anything else the call needs, such as If-Match with an order's version. */
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * One way in and out of the API. Cookies travel with every call, because the
 * refresh pass lives in one; the access pass goes in the header instead, so it
 * is never written to disk.
 */
export async function ask<T>(path: string, { method = "GET", body, token, headers = {}, signal }: Ask = {}): Promise<T> {
  let answer: Response;
  try {
    answer = await fetch(`${API_URL}/v1${path}`, {
      method,
      credentials: "include",
      signal,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "OFFLINE", "We cannot reach the server. Check the connection and try again.");
  }

  if (answer.status === 204) return undefined as T;

  const text = await answer.text();
  const parsed: unknown = text ? JSON.parse(text) : null;
  if (answer.ok) return parsed as T;

  const problem = (parsed ?? {}) as { code?: string; detail?: string; title?: string };
  throw new ApiError(answer.status, problem.code ?? null, problem.detail ?? problem.title ?? "Something went wrong.");
}
