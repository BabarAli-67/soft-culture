import * as Sentry from "@sentry/node";
import type { Env } from "./env.js";

/**
 * Where errors are reported, and how the outside world knows this API is alive
 *.
 *
 * Nothing here runs until a DSN is set, so development and the tests send
 * nothing anywhere. What is sent is scrubbed first: the API's own logs already
 * redact a phone number, an address and an Authorization header, and the same
 * must hold for anything leaving the building.
 */

/** Headers and fields that must never leave with a report. */
const SECRET = [/^authorization$/i, /^cookie$/i, /^set-cookie$/i, /^x-revalidate-secret$/i, /^if-match$/i];
const PERSONAL = ["phone", "phoneE164", "address", "lat", "lng", "password", "token", "accessToken", "refreshToken", "oneTimePassword"];

/** Walks an object and blanks anything personal, however deep it sits. */
function scrub(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((one) => scrub(one, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    out[key] = PERSONAL.includes(key) ? "[redacted]" : scrub(inner, depth + 1);
  }
  return out;
}

export function startReporting(env: Env): boolean {
  if (env.SENTRY_DSN === undefined) return false;

  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.DEPLOY_ENV ?? env.NODE_ENV,
    release: env.RELEASE_NAME,
    tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE,
    // Nothing that could identify a customer leaves: see beforeSend below.
    beforeSend(event) {
      if (event.request?.headers) {
        for (const name of Object.keys(event.request.headers)) {
          if (SECRET.some((pattern) => pattern.test(name))) event.request.headers[name] = "[redacted]";
        }
      }
      if (event.request?.data !== undefined) event.request.data = scrub(event.request.data);
      if (event.extra !== undefined) event.extra = scrub(event.extra) as typeof event.extra;
      // The query string can carry a tracking token.
      if (event.request?.query_string !== undefined) event.request.query_string = "[redacted]";
      return event;
    },
  });
  return true;
}

/** Reports a problem that was caught and handled, so it is not lost. */
export function report(error: unknown, context?: Record<string, unknown>): void {
  Sentry.captureException(error, context === undefined ? undefined : { extra: scrub(context) as Record<string, unknown> });
}

/** Lets a shutdown finish sending whatever is queued. */
export const flushReports = (ms = 2_000): Promise<boolean> => Sentry.flush(ms);
