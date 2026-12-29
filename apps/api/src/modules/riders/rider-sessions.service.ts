import { createHash, randomBytes } from "node:crypto";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "../shop/clock.js";
import { RIDER_SESSION_DAYS } from "./rider-cookie.js";

function fresh(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}

/** Sessions for the rider's own phone screen. Same shape as the customer's. */
@Injectable()
export class RiderSessionsService {
  constructor(private readonly prisma: PrismaService, private readonly clock: Clock) {}

  async sign(riderId: string): Promise<string> {
    const now = this.clock.now();
    const { token, hash } = fresh();
    const expiresAt = new Date(now.getTime() + RIDER_SESSION_DAYS * 24 * 60 * 60 * 1000);
    await this.prisma.riderSession.create({
      data: { riderId, tokenHash: hash, createdAt: now, expiresAt, lastSeenAt: now },
    });
    await this.prisma.riderSession.deleteMany({ where: { expiresAt: { lt: now } } });
    return token;
  }

  async whoFor(token: string | null): Promise<string | null> {
    if (!token) return null;
    const hash = createHash("sha256").update(token).digest("hex");
    const now = this.clock.now();
    const session = await this.prisma.riderSession.findUnique({ where: { tokenHash: hash } });
    if (!session || session.expiresAt <= now) return null;
    if (session.lastSeenAt.getTime() < now.getTime() - 60 * 60 * 1000) {
      await this.prisma.riderSession.update({ where: { id: session.id }, data: { lastSeenAt: now } }).catch(() => undefined);
    }
    return session.riderId;
  }

  async mustBeSignedIn(token: string | null): Promise<string> {
    const riderId = await this.whoFor(token);
    if (riderId === null) throw new UnauthorizedException("Please sign in.");
    return riderId;
  }

  async forget(token: string | null): Promise<void> {
    if (!token) return;
    const hash = createHash("sha256").update(token).digest("hex");
    await this.prisma.riderSession.deleteMany({ where: { tokenHash: hash } });
  }
}
