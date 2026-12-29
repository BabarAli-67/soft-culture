import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { readCustomerCookie } from "./customer-cookie.js";
import { CustomerSessionsService } from "./customer-sessions.service.js";

/** Pulls the customer out of the cookie and refuses the request without one. */
@Injectable()
export class CustomerGuard implements CanActivate {
  constructor(private readonly sessions: CustomerSessionsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { customerId?: string }>();
    const token = readCustomerCookie(request);
    const customerId = await this.sessions.whoFor(token);
    if (customerId === null) throw new UnauthorizedException("Please sign in.");
    request.customerId = customerId;
    return true;
  }
}
