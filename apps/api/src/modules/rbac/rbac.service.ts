import { Injectable } from "@nestjs/common";
import { type Permission, PERMISSIONS, type Role } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "../shop/clock.js";

/** How long the role sheet may be reused before it is read again. */
const CACHE_MS = 30_000;

const known = new Set<string>(PERMISSIONS);

export interface StaffNow {
  id: string;
  email: string;
  name: string;
  role: Role;
  permissions: Permission[];
  permissionVersion: number;
  isActive: boolean;
  lockedUntil: Date | null;
}

/**
 * Reads who may do what from the database, which the seed fills from
 * @sc/shared. The sheet is the same for everyone with a role, so it is kept
 * for half a minute; a single person's row is never cached.
 */
@Injectable()
export class RbacService {
  private sheet: { at: number; byRole: Map<string, Permission[]> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** Throws nothing: a role with no rows simply has no rights. */
  async permissionsOf(role: string): Promise<Permission[]> {
    const sheet = await this.roleSheet();
    return sheet.get(role) ?? [];
  }

  /** Reads this one person again, rights and all. Null if they are gone. */
  async staffNow(id: string): Promise<StaffNow | null> {
    const row = await this.prisma.staffUser.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        isActive: true,
        lockedUntil: true,
        permissionVersion: true,
        role: { select: { name: true, permissions: { select: { permission: { select: { name: true } } } } } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role.name as Role,
      permissions: row.role.permissions.map(({ permission }) => permission.name).filter(this.isKnown).sort(),
      permissionVersion: row.permissionVersion,
      isActive: row.isActive,
      lockedUntil: row.lockedUntil,
    };
  }

  /** Forgets the cached sheet, for the moment after rights change. */
  forget(): void {
    this.sheet = null;
  }

  private async roleSheet(): Promise<Map<string, Permission[]>> {
    const now = this.clock.now().getTime();
    if (this.sheet && now - this.sheet.at < CACHE_MS) return this.sheet.byRole;
    const rows = await this.prisma.role.findMany({
      select: { name: true, permissions: { select: { permission: { select: { name: true } } } } },
    });
    const byRole = new Map<string, Permission[]>(
      rows.map(({ name, permissions }) => [name, permissions.map(({ permission }) => permission.name).filter(this.isKnown).sort()]),
    );
    this.sheet = { at: now, byRole };
    return byRole;
  }

  /** A right the code does not know is ignored, never granted. */
  private readonly isKnown = (name: string): name is Permission => known.has(name);
}
