import type { Request, Response } from "express";
import { parse, serialize } from "cookie";
import { REFRESH_DAYS } from "./tokens.service.js";

export const REFRESH_COOKIE = "sc_refresh";

/**
 * The refresh pass only ever travels to the sign-in routes of the API host:
 * httpOnly keeps it away from scripts, SameSite=Strict keeps another site from
 * spending it, and the path keeps it off every other call the admin makes.
 * Secure is left off outside production only because http://localhost has no
 * certificate; the admin site itself is https everywhere else.
 */
const PATH = "/v1/admin/auth";

export function setRefreshCookie(response: Response, token: string, production: boolean): void {
  response.append(
    "Set-Cookie",
    serialize(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: production,
      sameSite: "strict",
      path: PATH,
      maxAge: REFRESH_DAYS * 24 * 60 * 60,
    }),
  );
}

export function clearRefreshCookie(response: Response, production: boolean): void {
  response.append("Set-Cookie", serialize(REFRESH_COOKIE, "", { httpOnly: true, secure: production, sameSite: "strict", path: PATH, maxAge: 0 }));
}

export function readRefreshCookie(request: Request): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  return parse(header)[REFRESH_COOKIE] ?? null;
}
