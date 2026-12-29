import { permissionsOf, ROLES, type Role } from "@sc/shared";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { makeNonce, policyFor } from "./lib/csp";
import { firstPageFor } from "./lib/nav";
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
 *
 * It also writes the content security policy, which is enforced here rather
 * than merely reported: every answer carries a fresh nonce, and anything
 * injected into a page has none.
 */

/** Open to anyone: the sign-in page and the page that says you have no access. */
const PUBLIC_PATHS = ["/login", "/no-access"];

const isRole = (value: string | undefined): value is Role => ROLES.includes((value ?? "") as Role);

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const nonce = makeNonce();
  const policy = policyFor(nonce, API, process.env.NODE_ENV === "development");

  /**
   * Next reads the nonce back out of the policy on the request, and puts it on
   * its own script tags. Without the request header the page would render with
   * no nonce at all and nothing would run.
   */
  const guarded = (answer: NextResponse): NextResponse => {
    answer.headers.set("Content-Security-Policy", policy);
    return answer;
  };
  const onwards = () => {
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("Content-Security-Policy", policy);
    return guarded(NextResponse.next({ request: { headers } }));
  };
  const hint = request.cookies.get(HINT_COOKIE)?.value;
  const role = isRole(hint) ? hint : null;

  if (PUBLIC_PATHS.includes(pathname)) {
    // Already signed in: no reason to look at the sign-in page again.
    if (role && pathname === "/login") return guarded(NextResponse.redirect(new URL(firstPageFor(permissionsOf(role)), request.url)));
    return onwards();
  }

  if (!role) {
    const login = new URL("/login", request.url);
    // Everything but the host, so this cannot be turned into a jump to another site.
    if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
    const answer = guarded(NextResponse.redirect(login));
    if (hint !== undefined) answer.cookies.delete(HINT_COOKIE);
    return answer;
  }

  if (pathname === "/") return guarded(NextResponse.redirect(new URL(firstPageFor(permissionsOf(role)), request.url)));

  // A page this role may not open still renders, as a 403 from the page itself.
  return onwards();
}

export const config = {
  // Everything but Next's own files, the icons and anything with a dot in it.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
