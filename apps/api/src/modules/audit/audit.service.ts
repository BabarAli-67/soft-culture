import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { Clock } from "../shop/clock.js";

export interface AuditEntry {
  /** Null when nobody was identified, as in a sign-in with an unknown email. */
  actorId?: string | null;
  /** What happened, in dots: auth.login, staff.role_changed. */
  action: string;
  /** What it happened to: staff_user, order. */
  entity: string;
  entityId?: string | null;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  ip?: string | null;
}

/**
 * What staff did, kept for later reading. Nothing in the code changes a row
 * once it is written. Never put a password, a pass or a whole phone number in
 * `before` or `after`.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: entry.before,
        after: entry.after,
        ip: entry.ip ?? null,
        at: this.clock.now(),
      },
    });
  }

  /**
   * For the request path: a log that cannot be written must not stop someone
   * signing in, but it must be shouted about.
   */
  async tryRecord(entry: AuditEntry): Promise<void> {
    try {
      await this.record(entry);
    } catch (error) {
      this.logger.error(`Could not write the action log for ${entry.action}: ${(error as Error).message}`);
    }
  }
}
