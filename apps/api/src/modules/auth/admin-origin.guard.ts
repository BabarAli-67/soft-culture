import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { ENV, type Env } from "../../config/env.js";
import { WrongOriginException } from "./auth.problems.js";

/**
 * A browser on any other site may not start or spend an admin session, even
 * one the API's CORS list allows for the shop. A request with no Origin header
 * at all is not a cross-site browser request: that is curl, a test, or the
 * server itself.
 */
export function checkAdminOrigin(request: Request, adminOrigin: string): void {
  const origin = request.headers.origin;
  if (origin !== undefined && origin !== adminOrigin) throw new WrongOriginException();
}

@Injectable()
export class AdminOriginGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    checkAdminOrigin(context.switchToHttp().getRequest<Request>(), this.env.ADMIN_ORIGIN);
    return true;
  }
}
