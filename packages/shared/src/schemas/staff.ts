import { z } from "zod";
import { ROLES } from "../rbac.js";
import { idSchema, timestampSchema } from "./common.js";

/** Everything under /v1/admin/staff. Super admin only. */

export const staffRowSchema = z.object({
  id: idSchema,
  email: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  isActive: z.boolean(),
  /** Set while they still have to change the password they were given. */
  mustChangePassword: z.boolean(),
  lastLoginAt: timestampSchema.nullable(),
  /** Set while they are locked out after too many wrong passwords. */
  lockedUntil: timestampSchema.nullable(),
  createdAt: timestampSchema,
});

export const staffListSchema = z.object({ staff: z.array(staffRowSchema) });

export const staffInviteSchema = z.object({
  email: z.email().max(200).transform((value) => value.trim().toLowerCase()),
  name: z.string().trim().min(1).max(120),
  role: z.enum(ROLES),
});

/** The one-time password is shown once here and never again. */
export const staffInvitedSchema = z.object({
  staff: staffRowSchema,
  oneTimePassword: z.string(),
});

export const staffRoleSchema = z.object({ role: z.enum(ROLES) });
export const staffActiveSchema = z.object({ isActive: z.boolean() });

export const auditRowSchema = z.object({
  id: idSchema,
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  by: z.string().nullable(),
  at: timestampSchema,
});

export const auditListSchema = z.object({
  rows: z.array(auditRowSchema),
  nextBefore: timestampSchema.nullable(),
});

export const auditQuerySchema = z.object({
  staffId: idSchema.optional(),
  action: z.string().trim().max(60).optional(),
  before: timestampSchema.optional(),
  take: z.coerce.number().int().min(1).max(200).default(50),
});

export type StaffRow = z.infer<typeof staffRowSchema>;
export type StaffList = z.infer<typeof staffListSchema>;
export type StaffInvite = z.infer<typeof staffInviteSchema>;
export type StaffInvited = z.infer<typeof staffInvitedSchema>;
export type AuditRow = z.infer<typeof auditRowSchema>;
export type AuditList = z.infer<typeof auditListSchema>;
export type AuditQuery = z.infer<typeof auditQuerySchema>;
