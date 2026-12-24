import { Inject, Injectable } from "@nestjs/common";
import type { AdminLoginResponse, Permission, Role, StaffUser } from "@sc/shared";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../database/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { RbacService } from "../rbac/rbac.service.js";
import { Clock } from "../shop/clock.js";
import { SessionEndedException, SignInFailedException } from "./auth.problems.js";
import { checkPassword, dummyHash } from "./passwords.js";
import { hashRefresh, TokensService } from "./tokens.service.js";

const MINUTE = 60_000;
/** Five wrong passwords, then a quarter of an hour's wait. */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;

export interface SignedIn extends AdminLoginResponse {
  /** Goes into the cookie, never into the body. */
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Every failure answers the same way, and takes about the same time: the
   * password is always checked against a hash, even when the email belongs to
   * nobody.
   */
  async login(email: string, password: string, ip: string | null): Promise<SignedIn> {
    const now = this.clock.now();
    const user = await this.prisma.staffUser.findUnique({ where: { email }, select: { id: true, password: true, isActive: true, failedAttempts: true, lockedUntil: true } });
    const right = await checkPassword(user?.password ?? (await dummyHash()), password);

    if (!user) {
      await this.audit.tryRecord({ action: "auth.login_failed", entity: "staff_user", ip, after: { reason: "NO_SUCH_EMAIL" } });
      throw new SignInFailedException();
    }

    const lockOver = user.lockedUntil !== null && user.lockedUntil <= now;
    const locked = user.lockedUntil !== null && !lockOver;
    if (locked || !user.isActive || !right) {
      await this.countFailure(user, { locked, lockOver, now, ip });
      throw new SignInFailedException();
    }

    const who = await this.rbac.staffNow(user.id);
    if (!who) throw new SignInFailedException();

    const familyId = this.tokens.newFamilyId();
    const refresh = this.tokens.newRefresh();
    await this.prisma.$transaction([
      this.prisma.staffUser.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: now } }),
      this.prisma.refreshToken.create({ data: { userId: user.id, familyId, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt, createdAt: now } }),
    ]);
    await this.audit.tryRecord({ actorId: user.id, action: "auth.login", entity: "staff_user", entityId: user.id, ip, after: { role: who.role } });

    const access = await this.tokens.signAccess({ userId: who.id, email: who.email, name: who.name, role: who.role, permissionVersion: who.permissionVersion });
    return { accessToken: access.token, expiresInSeconds: access.expiresInSeconds, user: this.describe(who), refreshToken: refresh.token };
  }

  /**
   * Swaps a refresh pass for the next one. A pass that was already swapped is
   * either a stolen copy or a copy left behind, and either way every pass from
   * that sign-in is cancelled.
   */
  async refresh(token: string | null, ip: string | null): Promise<SignedIn> {
    if (!token) throw new SessionEndedException();
    const now = this.clock.now();
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashRefresh(token) } });
    if (!row) throw new SessionEndedException();

    if (row.revokedAt !== null) {
      // A pass revoked by signing out is the same browser coming back, not a
      // thief: that family is already closed, so there is nothing to call back.
      if (row.revokedReason === "LOGOUT") throw new SessionEndedException();
      await this.revokeFamily(row.familyId, "REUSE", now);
      await this.audit.tryRecord({ actorId: row.userId, action: "auth.refresh_reuse", entity: "staff_user", entityId: row.userId, ip, after: { familyId: row.familyId } });
      throw new SessionEndedException();
    }
    if (row.expiresAt <= now) throw new SessionEndedException();

    const who = await this.rbac.staffNow(row.userId);
    if (!who || !who.isActive || (who.lockedUntil !== null && who.lockedUntil > now)) {
      await this.revokeFamily(row.familyId, "DEACTIVATED", now);
      throw new SessionEndedException();
    }

    const next = this.tokens.newRefresh();
    const swapped = await this.prisma.$transaction(async (db) => {
      // Two renewals at once: only the one that revokes the old row may carry on.
      const { count } = await db.refreshToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: now, revokedReason: "ROTATED" } });
      if (count !== 1) return false;
      await db.refreshToken.create({ data: { userId: row.userId, familyId: row.familyId, tokenHash: next.tokenHash, expiresAt: next.expiresAt, createdAt: now } });
      return true;
    });
    if (!swapped) throw new SessionEndedException();

    const access = await this.tokens.signAccess({ userId: who.id, email: who.email, name: who.name, role: who.role, permissionVersion: who.permissionVersion });
    return { accessToken: access.token, expiresInSeconds: access.expiresInSeconds, user: this.describe(who), refreshToken: next.token };
  }

  /** Ends this sign-in everywhere, and says nothing about a pass we do not know. */
  async logout(token: string | null, actorId: string | null, ip: string | null): Promise<void> {
    const now = this.clock.now();
    if (token) {
      const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashRefresh(token) }, select: { familyId: true, userId: true } });
      if (row) {
        await this.revokeFamily(row.familyId, "LOGOUT", now);
        await this.audit.tryRecord({ actorId: row.userId, action: "auth.logout", entity: "staff_user", entityId: row.userId, ip });
        return;
      }
    }
    if (actorId) await this.audit.tryRecord({ actorId, action: "auth.logout", entity: "staff_user", entityId: actorId, ip });
  }

  describe(who: { id: string; email: string; name: string; role: Role; permissions: Permission[]; permissionVersion: number }): StaffUser {
    return { id: who.id, email: who.email, name: who.name, role: who.role, permissions: who.permissions, permissionVersion: who.permissionVersion };
  }

  get production(): boolean {
    return this.env.NODE_ENV === "production";
  }

  private async countFailure(
    user: { id: string; failedAttempts: number },
    { locked, lockOver, now, ip }: { locked: boolean; lockOver: boolean; now: Date; ip: string | null },
  ): Promise<void> {
    if (locked) {
      await this.audit.tryRecord({ actorId: user.id, action: "auth.login_failed", entity: "staff_user", entityId: user.id, ip, after: { reason: "LOCKED" } });
      return;
    }
    const attempts = (lockOver ? 0 : user.failedAttempts) + 1;
    const locking = attempts >= MAX_FAILURES;
    // Locking resets the count, so the next lock also takes five wrong passwords.
    await this.prisma.staffUser.update({
      where: { id: user.id },
      data: { failedAttempts: locking ? 0 : attempts, lockedUntil: locking ? new Date(now.getTime() + LOCK_MINUTES * MINUTE) : null },
    });
    if (locking) await this.revokeFamilyOfUser(user.id, now);
    await this.audit.tryRecord({
      actorId: user.id,
      action: locking ? "auth.locked" : "auth.login_failed",
      entity: "staff_user",
      entityId: user.id,
      ip,
      after: locking ? { lockedForMinutes: LOCK_MINUTES } : { attempts },
    });
  }

  private async revokeFamily(familyId: string, reason: string, now: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: now, revokedReason: reason } });
  }

  /** A locked account keeps no open sessions: the password alone is no longer enough. */
  private async revokeFamilyOfUser(userId: string, now: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now, revokedReason: "LOCKED" } });
  }
}
