import { z } from "zod";
import { PERMISSIONS, ROLES } from "../rbac.js";
import { phoneSchema } from "./common.js";
import { phoneCodeSchema } from "./payment.js";

/**
 * Staff sign-in and the customer phone code (SC-4.1). Answers carry no secret
 * beyond the access pass itself: the refresh pass lives in a cookie the browser
 * cannot read.
 */

export const staffEmailSchema = z.string().trim().toLowerCase().pipe(z.email("Expected an email address")).pipe(z.string().max(254));

/** Long enough to be worth having, short enough that argon2 cannot be used to stall the server. */
export const staffPasswordSchema = z.string().min(12, "Use at least 12 characters").max(200);

/** POST /v1/admin/auth/login */
export const adminLoginRequestSchema = z.object({
  email: staffEmailSchema,
  // Not staffPasswordSchema: a short password is a wrong password, answered like any other.
  password: z.string().min(1).max(200),
});

export const roleSchema = z.enum(ROLES);
export const permissionSchema = z.enum(PERMISSIONS);

/** Who is signed in. The same shape from login and from GET /me. */
export const staffUserSchema = z.object({
  id: z.uuidv7(),
  email: z.string(),
  name: z.string(),
  role: roleSchema,
  /** Every right this person has right now, worked out from the role in the database. */
  permissions: z.array(permissionSchema),
  /** Goes up whenever the rights change, which makes older passes untrustworthy. */
  permissionVersion: z.int().nonnegative(),
});

export const adminLoginResponseSchema = z.object({
  accessToken: z.string(),
  expiresInSeconds: z.int().positive(),
  user: staffUserSchema,
});

/** GET /v1/admin/auth/me and POST /v1/admin/auth/refresh */
export const adminMeResponseSchema = z.object({ user: staffUserSchema });
export const adminRefreshResponseSchema = adminLoginResponseSchema;

/** POST /v1/otp/verify: checks a code without using it up. */
export const otpVerifyRequestSchema = z.object({ phone: phoneSchema, code: phoneCodeSchema });
export const otpVerifyResponseSchema = z.object({ verified: z.literal(true) });

export type AdminLoginRequest = z.input<typeof adminLoginRequestSchema>;
export type AdminLoginResponse = z.infer<typeof adminLoginResponseSchema>;
export type AdminMeResponse = z.infer<typeof adminMeResponseSchema>;
export type AdminRefreshResponse = z.infer<typeof adminRefreshResponseSchema>;
export type StaffUser = z.infer<typeof staffUserSchema>;
export type OtpVerifyRequest = z.input<typeof otpVerifyRequestSchema>;
export type OtpVerifyResponse = z.infer<typeof otpVerifyResponseSchema>;
