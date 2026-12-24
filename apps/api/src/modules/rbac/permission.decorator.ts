import { SetMetadata } from "@nestjs/common";
import type { Permission } from "@sc/shared";

export const PERMISSION_KEY = "sc:permission";

/** Marks a route as staff-only and says which right it needs. */
export const RequirePermission = (permission: Permission) => SetMetadata(PERMISSION_KEY, permission);
