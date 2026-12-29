import type { Request, Response } from "express";
import { parse, serialize } from "cookie";

export const CUSTOMER_COOKIE = "sc_customer";

/** Thirty days: long enough that a regular stays signed in, short enough that a shared phone forgets. */
export const CUSTOMER_SESSION_DAYS = 30;

/**
 * The shop's own sign-in cookie. SameSite=Lax rather than Strict, so that a
 * tap on a reorder link in WhatsApp still carries the sign-in on the way back
 * to the storefront; the cookie never travels to the admin host, because its
 * path is scoped to /v1.
 */
export function setCustomerCookie(response: Response, token: string, production: boolean): void {
  response.append(
    "Set-Cookie",
    serialize(CUSTOMER_COOKIE, token, {
      httpOnly: true,
      secure: production,
      sameSite: "lax",
      path: "/v1",
      maxAge: CUSTOMER_SESSION_DAYS * 24 * 60 * 60,
    }),
  );
}

export function clearCustomerCookie(response: Response, production: boolean): void {
  response.append(
    "Set-Cookie",
    serialize(CUSTOMER_COOKIE, "", { httpOnly: true, secure: production, sameSite: "lax", path: "/v1", maxAge: 0 }),
  );
}

export function readCustomerCookie(request: Request): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  return parse(header)[CUSTOMER_COOKIE] ?? null;
}
