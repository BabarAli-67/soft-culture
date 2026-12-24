import { Injectable, NotFoundException } from "@nestjs/common";
import type { Role } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Clock } from "../shop/clock.js";
import { RbacService } from "./rbac.service.js";

/**
 * Changes to a member of staff. Every change bumps `permissionVersion`, which
 * is what makes a pass already in someone's hands untrustworthy for anything
 * sensitive. The screens that call these arrive in SC-4.7.
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    private readonly clock: Clock,
  ) {}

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
