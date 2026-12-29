import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { readRiderCookie } from "./rider-cookie.js";
import { RiderSessionsService } from "./rider-sessions.service.js";

@Injectable()
export class RiderGuard implements CanActivate {
  constructor(private readonly sessions: RiderSessionsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { riderId?: string }>();
    const token = readRiderCookie(request);
    const riderId = await this.sessions.whoFor(token);
    if (riderId === null) throw new UnauthorizedException("Please sign in.");
    request.riderId = riderId;
    return true;
  }
}
