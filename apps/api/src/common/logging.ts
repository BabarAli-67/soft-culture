import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Params } from "nestjs-pino";
import type { DestinationStream } from "pino";

/**
 * JSON logs without personal data (MASTER_SPEC §6.7), in three layers:
 *  1. Requests log only method, path and status: no query, headers or body.
 *  2. Fields with these names are blanked wherever code logs them.
 *  3. Anything still shaped like a Pakistani mobile number is masked in the
 *     finished line, which covers messages, stack traces and database errors.
 */
const PRIVATE_FIELDS = [
  ...["phone", "phoneE164", "address", "authorization", "cookie", "password", "token", "otp"],
  ...["accessToken", "refreshToken", "trackingToken"],
];

const redactPaths = PRIVATE_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`, `*.*.*.${field}`]);

const MOBILE_NUMBER = /(?<!\d)(?:\+?92|0092|0)?[\s-]?3\d{2}[\s-]?\d{7}(?!\d)/g;

export const maskPhones = (text: string) => text.replace(MOBILE_NUMBER, "[phone]");

const REQUEST_ID = /^[\w-]{8,64}$/;

/** Keeps a caller's id, so one id follows a request from the storefront to here. */
function requestId(request: IncomingMessage, response: ServerResponse): string {
  const given = request.headers["x-request-id"];
  const id = typeof given === "string" && REQUEST_ID.test(given) ? given : randomUUID();
  response.setHeader("X-Request-Id", id);
  return id;
}

/** Without the query string, which can hold a phone number. */
export const pathOf = (url = "") => url.split("?", 1)[0] ?? "";

export function loggerOptions(stream?: DestinationStream): Params {
  const options = {
    level: "info",
    genReqId: requestId,
    redact: { paths: redactPaths, censor: "[redacted]" },
    hooks: { streamWrite: maskPhones },
    serializers: {
      req: (request: { id: string; method: string; url: string }) => ({
        id: request.id,
        method: request.method,
        path: pathOf(request.url),
      }),
      res: (response: { statusCode: number }) => ({ status: response.statusCode }),
    },
    // Probes run every few seconds. Failures are logged by the health check itself.
    autoLogging: { ignore: (request: IncomingMessage) => pathOf(request.url) === "/v1/health" },
  };
  return { pinoHttp: stream ? [options, stream] : options };
}
