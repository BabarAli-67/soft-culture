import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Permission } from "@sc/shared";
import type { Request } from "express";
import { ENV, type Env } from "../../config/env.js";
import { PERMISSION_KEY } from "../rbac/permission.decorator.js";
import { RbacService } from "../rbac/rbac.service.js";
import { isSensitive } from "../rbac/sensitive.js";
import { Clock } from "../shop/clock.js";
import { checkAdminOrigin } from "./admin-origin.guard.js";
import { NotAllowedException, NotSignedInException } from "./auth.problems.js";
import { type AccessClaims, TokensService } from "./tokens.service.js";

export interface StaffRequest extends Request {
  staff?: AccessClaims;
}

/**
 * Lets staff through and checks one right. An ordinary right is read from the
 * pass, which lasts fifteen minutes; a sensitive one (money, stock, other
 * people's access) is checked against the database every time, so a sacking,
 * a lock or a change of role bites at once.
 */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly rbac: RbacService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<StaffRequest>();
    checkAdminOrigin(request, this.env.ADMIN_ORIGIN);

    const header = request.headers.authorization ?? "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    const claims = token ? await this.tokens.readAccess(token) : null;
    if (!claims) throw new NotSignedInException();
    request.staff = claims;

    const needed = this.reflector.getAllAndOverride<Permission | undefined>(PERMISSION_KEY, [context.getHandler(), context.getClass()]);
    if (!needed) return true;

    if (!isSensitive(needed)) {
      const allowed = await this.rbac.permissionsOf(claims.role);
      if (!allowed.includes(needed)) throw new NotAllowedException();
      return true;
    }

    const now = await this.rbac.staffNow(claims.userId);
    if (!now || !now.isActive || (now.lockedUntil !== null && now.lockedUntil > this.clock.now())) throw new NotSignedInException();
    if (!now.permissions.includes(needed)) throw new NotAllowedException();
    request.staff = { userId: now.id, email: now.email, name: now.name, role: now.role, permissionVersion: now.permissionVersion };
    return true;
  }
}
