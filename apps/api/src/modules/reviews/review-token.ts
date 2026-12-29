import { createHmac, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";

const REVIEW_DAYS = 30;

const base64url = (input: Buffer) =>
  input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Signed link in the WhatsApp receipt that opens a one-tap rating page. */
@Injectable()
export class ReviewTokens {
  constructor(@Inject(ENV) private readonly env: Env) {}

  issue(orderId: string, now: Date = new Date()): { token: string; expiresAt: Date } {
    const expiresAt = new Date(now.getTime() + REVIEW_DAYS * 24 * 60 * 60 * 1_000);
    const payload = `${orderId}.${expiresAt.getTime()}`;
    const mac = createHmac("sha256", this.env.REVIEW_TOKEN_SECRET).update(payload).digest();
    return { token: `${payload}.${base64url(mac)}`, expiresAt };
  }

  verify(token: string, now: Date = new Date()): { orderId: string } | null {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [orderId, expiresAtRaw, signature] = parts;
    if (!orderId || !expiresAtRaw || !signature) return null;
    const expiresAt = Number(expiresAtRaw);
    if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) return null;
    const expected = createHmac("sha256", this.env.REVIEW_TOKEN_SECRET)
      .update(`${orderId}.${expiresAtRaw}`)
      .digest();
    const sig = Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (sig.length !== expected.length) return null;
    return timingSafeEqual(sig, expected) ? { orderId } : null;
  }
}
