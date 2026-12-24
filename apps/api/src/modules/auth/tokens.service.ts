import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Role } from "@sc/shared";
import { jwtVerify, SignJWT } from "jose";
import { ENV, type Env } from "../../config/env.js";
import { Clock } from "../shop/clock.js";

const MINUTE = 60_000;
/** The access pass. Short, because nothing can call it back before it runs out. */
export const ACCESS_MINUTES = 15;
/** The refresh pass. Long, but every use swaps it for a new one. */
export const REFRESH_DAYS = 7;
/** Allows for a server clock a minute off either way. */
const SKEW_SECONDS = 60;

const ISSUER = "soft-culture";
const AUDIENCE = "soft-culture-admin";

export interface AccessClaims {
  userId: string;
  email: string;
  name: string;
  role: Role;
  /** The rights version the pass was made with. Older than the row means re-read the row. */
  permissionVersion: number;
}

@Injectable()
export class TokensService {
  private readonly key: Uint8Array;

  constructor(
    @Inject(ENV) env: Env,
    private readonly clock: Clock,
  ) {
    this.key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  }

  async signAccess(claims: AccessClaims): Promise<{ token: string; expiresInSeconds: number }> {
    const now = this.clock.now();
    const expiresInSeconds = ACCESS_MINUTES * 60;
    const token = await new SignJWT({ email: claims.email, name: claims.name, role: claims.role, pv: claims.permissionVersion })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(Math.floor(now.getTime() / 1_000))
      .setExpirationTime(Math.floor(now.getTime() / 1_000) + expiresInSeconds)
      .sign(this.key);
    return { token, expiresInSeconds };
  }

  /** Null for anything we did not sign, or that has run out. */
  async readAccess(token: string): Promise<AccessClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        clockTolerance: SKEW_SECONDS,
        currentDate: this.clock.now(),
      });
      const { sub, email, name, role, pv } = payload as { sub?: string; email?: string; name?: string; role?: string; pv?: number };
      if (!sub || typeof email !== "string" || typeof name !== "string" || typeof role !== "string" || typeof pv !== "number") return null;
      return { userId: sub, email, name, role: role as Role, permissionVersion: pv };
    } catch {
      return null;
    }
  }

  /** A fresh refresh pass: 32 random bytes, kept only as a hash. */
  newRefresh(): { token: string; tokenHash: string; expiresAt: Date } {
    const token = randomBytes(32).toString("base64url");
    return {
      token,
      tokenHash: hashRefresh(token),
      expiresAt: new Date(this.clock.now().getTime() + REFRESH_DAYS * 24 * 60 * MINUTE),
    };
  }

  newFamilyId(): string {
    return randomUUID();
  }
}

/** Plain SHA-256: the pass is 256 random bits already, so there is nothing to guess. */
export const hashRefresh = (token: string): string => createHash("sha256").update(token).digest("hex");
