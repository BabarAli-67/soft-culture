import { createHash, randomBytes } from "node:crypto";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "../shop/clock.js";
import { CUSTOMER_SESSION_DAYS } from "./customer-cookie.js";

/** Opaque, 256-bit, printable. The database holds only the hash. */
function fresh(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}

/**
 * The shop's sign-in sessions. The cookie holds the token; the database holds
 * its hash and when the session stops. Signing someone in makes a row and
 * returns the token to the browser; signing them out takes the row away, so a
 * stolen cookie stops working the moment they say so.
 */
@Injectable()
export class CustomerSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async sign(customerId: string): Promise<string> {
    const now = this.clock.now();
    const { token, hash } = fresh();
    const expiresAt = new Date(now.getTime() + CUSTOMER_SESSION_DAYS * 24 * 60 * 60 * 1000);
    await this.prisma.customerSession.create({
      data: { customerId, tokenHash: hash, createdAt: now, expiresAt, lastSeenAt: now },
    });
    // While we are here, forget sessions that stopped working long ago.
    await this.prisma.customerSession.deleteMany({ where: { expiresAt: { lt: now } } });
    return token;
  }

  /** The customer id for a cookie, or null when it is forged, expired or signed out. */
  async whoFor(token: string | null): Promise<string | null> {
    if (!token) return null;
    const hash = createHash("sha256").update(token).digest("hex");
    const now = this.clock.now();
    const session = await this.prisma.customerSession.findUnique({ where: { tokenHash: hash } });
    if (!session || session.expiresAt <= now) return null;
    // A session that has been seen before gets its lastSeen bumped, not more often than once an hour.
    if (session.lastSeenAt.getTime() < now.getTime() - 60 * 60 * 1000) {
      await this.prisma.customerSession.update({ where: { id: session.id }, data: { lastSeenAt: now } }).catch(() => undefined);
    }
    return session.customerId;
  }

  async mustBeSignedIn(token: string | null): Promise<string> {
    const customerId = await this.whoFor(token);
    if (customerId === null) throw new UnauthorizedException("Please sign in.");
    return customerId;
  }

  async forget(token: string | null): Promise<void> {
    if (!token) return;
    const hash = createHash("sha256").update(token).digest("hex");
    await this.prisma.customerSession.deleteMany({ where: { tokenHash: hash } });
  }
}
