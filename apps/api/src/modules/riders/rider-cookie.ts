import type { Request, Response } from "express";
import { parse, serialize } from "cookie";

export const RIDER_COOKIE = "sc_rider";
export const RIDER_SESSION_DAYS = 14;

export function setRiderCookie(response: Response, token: string, production: boolean): void {
  response.append(
    "Set-Cookie",
    serialize(RIDER_COOKIE, token, {
      httpOnly: true,
      secure: production,
      sameSite: "lax",
      path: "/v1",
      maxAge: RIDER_SESSION_DAYS * 24 * 60 * 60,
    }),
  );
}

export function clearRiderCookie(response: Response, production: boolean): void {
  response.append(
    "Set-Cookie",
    serialize(RIDER_COOKIE, "", { httpOnly: true, secure: production, sameSite: "lax", path: "/v1", maxAge: 0 }),
  );
}

export function readRiderCookie(request: Request): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  return parse(header)[RIDER_COOKIE] ?? null;
}
