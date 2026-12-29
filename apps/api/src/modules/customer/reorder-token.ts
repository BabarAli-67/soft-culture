import { createHmac, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";

/** The one-tap link in the WhatsApp receipt is good for thirty days. */
export const REORDER_DAYS = 30;

const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("base64url");

const same = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * A signed, self-contained pass that says one thing — "this visitor placed
 * this order" — and opens nothing else. The order's id and when the link
 * stops working are written into it and signed. Nothing about who the customer
 * is or what they bought is in the token itself.
 */
@Injectable()
export class ReorderTokens {
  constructor(@Inject(ENV) private readonly env: Env) {}

  issue(orderId: string, now = new Date()): { token: string; expiresAt: Date } {
    const expiresAt = new Date(now.getTime() + REORDER_DAYS * 24 * 60 * 60 * 1000);
    const body = `${orderId}.${expiresAt.getTime()}`;
    return { token: `${body}.${sign(this.env.REORDER_TOKEN_SECRET, body)}`, expiresAt };
  }

  /** The order id this pass is for, or null if it is forged, broken or over 30 days old. */
  read(token: unknown, now = new Date()): string | null {
    if (typeof token !== "string") return null;
    const [orderId, expiry, signature] = token.split(".");
    if (!orderId || !expiry || !signature) return null;
    if (!same(signature, sign(this.env.REORDER_TOKEN_SECRET, `${orderId}.${expiry}`))) return null;
    return Number(expiry) > now.getTime() ? orderId : null;
  }
}
