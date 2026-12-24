import { randomInt } from "node:crypto";
import { type Permission, PERMISSIONS, permissionsOf, type Role, ROLES } from "@sc/shared";
import { hashPassword } from "../modules/auth/passwords.js";
import type { PrismaClient } from "../generated/prisma/client.js";

const LABELS: Record<Role, string> = {
  super_admin: "Super admin",
  manager: "Manager",
  cashier: "Cashier",
  kitchen: "Kitchen",
};

/** No letters or digits that look alike, so a password read aloud still works. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const PASSWORD_LENGTH = 20;

export const newPassword = (): string => Array.from({ length: PASSWORD_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

/**
 * Copies the matrix in @sc/shared into the database, which is what the server
 * actually reads. Safe to run again: rights that were taken away in the code
 * are taken away here too.
 */
export async function seedRbac(prisma: PrismaClient): Promise<void> {
  for (const name of PERMISSIONS) {
    await prisma.permission.upsert({ where: { name }, create: { name }, update: {} });
  }
  const permissionIds = new Map((await prisma.permission.findMany({ select: { id: true, name: true } })).map(({ name, id }) => [name, id]));

  for (const role of ROLES) {
    const { id: roleId } = await prisma.role.upsert({ where: { name: role }, create: { name: role, label: LABELS[role] }, update: { label: LABELS[role] } });
    const wanted = permissionsOf(role);
    const wantedIds = wanted.map((name) => permissionIds.get(name)).filter((id): id is string => id !== undefined);

    await prisma.rolePermission.deleteMany({ where: { roleId, permissionId: { notIn: wantedIds } } });
    for (const permissionId of wantedIds) {
      await prisma.rolePermission.upsert({ where: { roleId_permissionId: { roleId, permissionId } }, create: { roleId, permissionId }, update: {} });
    }
  }
}

/**
 * Makes the first super admin if SEED_ADMIN_EMAIL is set and nobody has that
 * email yet. The password is shown once and never stored in plain text; if it
 * is lost, delete the row and run the seed again.
 */
export async function seedSuperAdmin(prisma: PrismaClient, email: string | undefined, name: string | undefined): Promise<string | null> {
  if (!email) return null;
  const existing = await prisma.staffUser.findUnique({ where: { email }, select: { id: true } });
  if (existing) return null;

  const role = await prisma.role.findUnique({ where: { name: "super_admin" satisfies Role }, select: { id: true } });
  if (!role) throw new Error("Roles are not seeded yet");

  const password = newPassword();
  await prisma.staffUser.create({
    data: { email, name: name ?? "Super admin", password: await hashPassword(password), roleId: role.id, mustChangePassword: true },
  });
  return password;
}

/** For a test or a script that wants a staff row without the console output. */
export async function makeStaff(
  prisma: PrismaClient,
  { email, name, role, password }: { email: string; name: string; role: Role; password: string },
): Promise<{ id: string }> {
  const found = await prisma.role.findUnique({ where: { name: role }, select: { id: true } });
  if (!found) throw new Error(`Role ${role} is not seeded`);
  return prisma.staffUser.create({
    data: { email, name, role: { connect: { id: found.id } }, password: await hashPassword(password) },
    select: { id: true },
  });
}

export type { Permission };
