import { createHmac, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";

/** Long enough for a coffee, short enough that a copied address soon stops working. */
export const TOKEN_MINUTES = 15;

const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("base64url");

const same = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * A short-lived pass for the live connection. It says one thing — "this visitor may
 * watch this order" — and is handed out only to somebody who already gave the order's
 * code and its phone number. It holds no personal data and opens nothing else.
 */
@Injectable()
export class TrackingTokens {
  constructor(@Inject(ENV) private readonly env: Env) {}

  issue(code: string, now = new Date()): { token: string; expiresAt: Date } {
    const expiresAt = new Date(now.getTime() + TOKEN_MINUTES * 60_000);
    const body = `${code}.${expiresAt.getTime()}`;
    return { token: `${body}.${sign(this.env.TRACK_TOKEN_SECRET, body)}`, expiresAt };
  }

  /** The order code this pass is for, or null if it is forged, broken or out of date. */
  read(token: unknown, now = new Date()): string | null {
    if (typeof token !== "string") return null;
    const [code, expiry, signature] = token.split(".");
    if (!code || !expiry || !signature) return null;
    if (!same(signature, sign(this.env.TRACK_TOKEN_SECRET, `${code}.${expiry}`))) return null;
    return Number(expiry) > now.getTime() ? code : null;
  }
}
