import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import { DomainError } from "@sc/shared";
import type { Request, Response } from "express";
import { pathOf } from "./logging.js";
import { ValidationProblem } from "./validation.js";

/** RFC 7807 body. Branch on `type`; `title` and `detail` are for people. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  /** The path, without its query string. */
  instance: string;
  requestId: string;
  /** For `domain-rule`: the `code` of the @sc/shared rule that was broken. */
  code?: string;
  /** For `validation-failed`: what is wrong, field by field. */
  errors?: { path: string; message: string }[];
}

/**
 * A problem, plus any extra members the route added to explain itself — which
 * cart lines are unavailable, for instance. RFC 7807 §3.2 allows them, and a
 * client that does not know them ignores them.
 */
export type ProblemWithMembers = Problem & Record<string, unknown>;

// URNs rather than web addresses, so they stay valid whatever domain the API gets.
const problemType = (name: string) => `urn:soft-culture:problem:${name}`;

const TITLES: Record<number, [name: string, title: string]> = {
  400: ["bad-request", "Bad request"],
  401: ["unauthenticated", "Sign in required"],
  403: ["forbidden", "Not allowed"],
  404: ["not-found", "Not found"],
  405: ["method-not-allowed", "Method not allowed"],
  409: ["conflict", "Conflict"],
  413: ["too-large", "Request too large"],
  415: ["unsupported-media-type", "Unsupported media type"],
  422: ["unprocessable", "Cannot be processed"],
  429: ["rate-limited", "Too many requests"],
  503: ["unavailable", "Temporarily unavailable"],
};

type Description = Omit<Problem, "instance" | "requestId"> & Record<string, unknown>;

/**
 * A route may throw `new ConflictException({ message, members: { ... } })` to
 * put structured detail in the problem beside `detail`.
 */
function extraMembers(error: unknown): Record<string, unknown> {
  if (!(error instanceof HttpException)) return {};
  const body = error.getResponse();
  if (typeof body !== "object" || body === null) return {};
  const members = (body as { members?: unknown }).members;
  return typeof members === "object" && members !== null ? { ...(members as Record<string, unknown>) } : {};
}

function describe(error: unknown): Description {
  if (error instanceof ValidationProblem) {
    return { type: problemType("validation-failed"), title: "Some fields are not valid", status: 422, errors: error.errors };
  }
  if (error instanceof DomainError) {
    return { type: problemType("domain-rule"), title: "Not allowed by a business rule", status: 422, detail: error.message, code: error.code };
  }

  // Express and body-parser errors are not HttpExceptions but carry a status.
  const status = error instanceof HttpException ? error.getStatus() : (error as { statusCode?: unknown } | null)?.statusCode;
  if (typeof status === "number" && status >= 400 && status < 600 && status !== 500) {
    const [name, title] = TITLES[status] ?? [`http-${status}`, "Request failed"];
    const detail = error instanceof HttpException ? error.message : undefined;
    return { type: problemType(name), title, status, ...(detail && detail !== title ? { detail } : {}), ...extraMembers(error) };
  }
  // Never say what went wrong inside: the request id leads to the log line.
  return { type: problemType("internal"), title: "Something went wrong", status: 500 };
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id: string }>();
    const response = http.getResponse<Response>();

    const description = describe(error);
    if (description.status >= 500) this.logger.error(error instanceof Error ? error : new Error(String(error)));
    if (response.headersSent) {
      response.end();
      return;
    }

    const problem: ProblemWithMembers = { ...description, instance: pathOf(request.originalUrl), requestId: request.id };
    response.status(problem.status).type("application/problem+json").send(JSON.stringify(problem));
  }
}
