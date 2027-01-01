import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { AuditList, AuditQuery, Role, StaffInvite, StaffInvited, StaffRow } from "@sc/shared";
import { hashPassword } from "../auth/passwords.js";
import { PrismaService } from "../../database/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Clock } from "../shop/clock.js";
import { RbacService } from "./rbac.service.js";

/**
 * Changes to a member of staff. Every change bumps `permissionVersion`, which
 * is what makes a pass already in someone's hands untrustworthy for anything
 * sensitive.
 */

/** Easy to read out over a counter, hard to guess: 96 bits of randomness. */
const firstPassword = () => randomBytes(12).toString("base64url");

const rowOf = (row: {
  id: string;
  email: string;
  name: string;
  role: { name: string };
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
}): StaffRow => ({
  id: row.id,
  email: row.email,
  name: row.name,
  role: row.role.name as Role,
  isActive: row.isActive,
  mustChangePassword: row.mustChangePassword,
  lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
  lockedUntil: row.lockedUntil?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

const PICK = {
  id: true,
  email: true,
  name: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  lockedUntil: true,
  createdAt: true,
  role: { select: { name: true } },
} as const;
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    private readonly clock: Clock,
  ) {}

  /** Everyone who works here, the newest last. */
  async list(): Promise<StaffRow[]> {
    const rows = await this.prisma.staffUser.findMany({ select: PICK, orderBy: { createdAt: "asc" } });
    return rows.map(rowOf);
  }

  /**
   * Adds a person and gives back a one-time password. It is shown once, here,
   * and never stored in readable form: they must change it before anything they
   * do counts.
   */
  async invite(actorId: string | null, body: StaffInvite, ip: string | null): Promise<StaffInvited> {
    const taken = await this.prisma.staffUser.findUnique({ where: { email: body.email }, select: { id: true } });
    if (taken) throw new ConflictException("Somebody already works here with that email");
    const role = await this.prisma.role.findUnique({ where: { name: body.role }, select: { id: true } });
    if (!role) throw new NotFoundException("No such role");

    const oneTimePassword = firstPassword();
    const created = await this.prisma.staffUser.create({
      data: {
        email: body.email,
        name: body.name,
        roleId: role.id,
        password: await hashPassword(oneTimePassword),
        mustChangePassword: true,
      },
      select: PICK,
    });
    // The password itself is never written to the audit trail.
    await this.audit.record({
      actorId,
      action: "staff.added",
      entity: "staff_user",
      entityId: created.id,
      after: { email: body.email, name: body.name, role: body.role },
      ip,
    });
    return { staff: rowOf(created), oneTimePassword };
  }

  /**
   * What staff have done, newest first. Paged by the moment of the last row
   * rather than by an offset, so a busy day cannot make a page repeat itself.
   */
  async history(ask: AuditQuery): Promise<AuditList> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(ask.staffId === undefined ? {} : { actorId: ask.staffId }),
        ...(ask.action === undefined ? {} : { action: { startsWith: ask.action } }),
        ...(ask.before === undefined ? {} : { at: { lt: new Date(ask.before) } }),
      },
      select: { id: true, action: true, entity: true, entityId: true, at: true, actor: { select: { name: true } } },
      orderBy: { at: "desc" },
      take: ask.take + 1,
    });
    const page = rows.slice(0, ask.take);
    return {
      rows: page.map((row) => ({
        id: row.id,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        by: row.actor?.name ?? null,
        at: row.at.toISOString(),
      })),
      nextBefore: rows.length > ask.take ? (page.at(-1)?.at.toISOString() ?? null) : null,
    };
  }

  async changeRole(actorId: string | null, userId: string, role: Role, ip: string | null): Promise<void> {
    const before = await this.prisma.staffUser.findUnique({ where: { id: userId }, select: { role: { select: { name: true } } } });
    if (!before) throw new NotFoundException("No such member of staff");
    const next = await this.prisma.role.findUnique({ where: { name: role }, select: { id: true } });
    if (!next) throw new NotFoundException("No such role");
    if (before.role.name === role) return;

    await this.prisma.staffUser.update({ where: { id: userId }, data: { roleId: next.id, permissionVersion: { increment: 1 } } });
    this.rbac.forget();
    await this.audit.record({
      actorId,
      action: "staff.role_changed",
      entity: "staff_user",
      entityId: userId,
      before: { role: before.role.name },
      after: { role },
      ip,
    });
  }

  /**
   * Resets a member of staff's password. Returns the new one-time password so
   * the manager can read it out — it is never stored in plain text and a
   * `mustChangePassword` flag forces them to change it before anything they do
   * counts. Also revokes every live session so the old password is useless at
   * once.
   */
  async resetPassword(actorId: string | null, userId: string, ip: string | null): Promise<{ staff: StaffRow; oneTimePassword: string }> {
    const row = await this.prisma.staffUser.findUnique({ where: { id: userId }, select: PICK });
    if (!row) throw new NotFoundException("No such member of staff");
    const oneTimePassword = firstPassword();
    const now = this.clock.now();
    await this.prisma.$transaction([
      this.prisma.staffUser.update({
        where: { id: userId },
        data: {
          password: await hashPassword(oneTimePassword),
          mustChangePassword: true,
          permissionVersion: { increment: 1 },
          lockedUntil: null,
        },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: "PASSWORD_RESET" },
      }),
    ]);
    await this.audit.record({
      actorId,
      action: "staff.password_reset",
      entity: "staff_user",
      entityId: userId,
      ip,
    });
    return { staff: rowOf(row), oneTimePassword };
  }

  /** Switching someone off also closes every session they have open. */
  async setActive(actorId: string | null, userId: string, isActive: boolean, ip: string | null): Promise<void> {
    const before = await this.prisma.staffUser.findUnique({ where: { id: userId }, select: { isActive: true } });
    if (!before) throw new NotFoundException("No such member of staff");
    if (before.isActive === isActive) return;

    const now = this.clock.now();
    await this.prisma.staffUser.update({ where: { id: userId }, data: { isActive, permissionVersion: { increment: 1 } } });
    if (!isActive) {
      await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now, revokedReason: "DEACTIVATED" } });
    }
    await this.audit.record({
      actorId,
      action: isActive ? "staff.reactivated" : "staff.deactivated",
      entity: "staff_user",
      entityId: userId,
      before: { isActive: before.isActive },
      after: { isActive },
      ip,
    });
  }
}
