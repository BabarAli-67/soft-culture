import { can, type Permission, ROLES, type Role } from "@sc/shared";
import { cookies } from "next/headers";
import { forbidden } from "next/navigation";
import { HINT_COOKIE } from "./session-hint";

/**
 * Answers a page request with a real 403 when the role in the hint cookie may
 * not open it. The page beneath checks again on the client with the rights the
 * API reports, and every call the page makes is checked by the API itself, so
 * editing the hint buys nothing but an empty page.
 */
export async function requireRight(permission: Permission): Promise<void> {
  const hint = (await cookies()).get(HINT_COOKIE)?.value;
  const role = ROLES.includes((hint ?? "") as Role) ? (hint as Role) : null;
  if (!role || !can(role, permission)) forbidden();
}
