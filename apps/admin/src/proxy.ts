import { permissionsOf, ROLES, type Role } from "@sc/shared";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { firstPageFor, roleMayOpen } from "./lib/nav";
import { HINT_COOKIE } from "./lib/session-hint";

/**
 * Runs before any page. It sends anyone without a session to /login, keeping
 * the address they wanted so they land back on it, and it keeps a role away
 * from a page its role cannot open.
 *
 * The cookie it reads is a hint the panel writes for itself; the API's own
 * session cookie belongs to the API's site and never reaches this one. Anyone
 * can edit a hint, so this is about not painting a page nobody can use — the
 * API refuses every call on its own account, and the page checks again with
 * the rights that come back from /me.
 */

/** Open to anyone: the sign-in page and the page that says you have no access. */
const PUBLIC_PATHS = ["/login", "/no-access"];

const isRole = (value: string | undefined): value is Role => ROLES.includes((value ?? "") as Role);

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const hint = request.cookies.get(HINT_COOKIE)?.value;
  const role = isRole(hint) ? hint : null;

  if (PUBLIC_PATHS.includes(pathname)) {
    // Already signed in: no reason to look at the sign-in page again.
    if (role && pathname === "/login") return NextResponse.redirect(new URL(firstPageFor(permissionsOf(role)), request.url));
    return NextResponse.next();
  }

  if (!role) {
    const login = new URL("/login", request.url);
    // Everything but the host, so this cannot be turned into a jump to another site.
    if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
    const answer = NextResponse.redirect(login);
    if (hint !== undefined) answer.cookies.delete(HINT_COOKIE);
    return answer;
  }

  if (pathname === "/") return NextResponse.redirect(new URL(firstPageFor(permissionsOf(role)), request.url));

  // A page this role may not open still renders, as a 403 from the page itself.
  return NextResponse.next();
}

export const config = {
  // Everything but Next's own files, the icons and anything with a dot in it.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
