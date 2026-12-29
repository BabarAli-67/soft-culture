import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { Prisma } from "../../generated/prisma/client.js";
import { Clock } from "../shop/clock.js";

type Tx = Prisma.TransactionClient;

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford, no I L O U
const CODE_LENGTH = 12;
const EXPIRY_MONTHS = 12;
const MAX_FAILED = 5;
const LOCK_MINUTES = 10;

function freshCode(): string {
  const bytes = randomBytes(CODE_LENGTH);
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += ALPHABET[(bytes[i] ?? 0) % ALPHABET.length];
  return out;
}

function freshPin(): string {
  return String(randomInt(0, 10_000)).padStart(4, "0");
}

function hashPin(code: string, pin: string): string {
  return createHash("sha256").update(`gift:${code}:${pin}`).digest("hex");
}

function tidyCode(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

@Injectable()
export class GiftCardsService {
  constructor(private readonly prisma: PrismaService, private readonly clock: Clock) {}

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such branch");
    return branch.id;
  }

  /** Create a new card with a random code + PIN; hash the PIN before storing. */
  async buy(branchId: string, input: { amountPaisa: number; buyerPhone?: string; recipientPhone?: string }): Promise<{ code: string; pin: string; expiresAt: Date }> {
    const now = this.clock.now();
    const expiresAt = new Date(now);
    expiresAt.setMonth(expiresAt.getMonth() + EXPIRY_MONTHS);

    // A code collision inside a branch is almost impossible, but still refuse
    // and retry rather than overwrite one.
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = freshCode();
      const pin = freshPin();
      try {
        await this.prisma.$transaction(async (db) => {
          const card = await db.giftCard.create({
            data: {
              branchId,
              code,
              pinHash: hashPin(code, pin),
              initialPaisa: BigInt(input.amountPaisa),
              balancePaisa: BigInt(input.amountPaisa),
              expiresAt,
              buyerPhoneE164: input.buyerPhone ?? null,
              recipientPhoneE164: input.recipientPhone ?? null,
            },
          });
          await db.giftCardEntry.create({
            data: { cardId: card.id, amountPaisa: BigInt(input.amountPaisa), reason: "PURCHASE" },
          });
        });
        return { code, pin, expiresAt };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
        throw error;
      }
    }
    throw new BadRequestException("Could not pick a fresh code. Try again.");
  }

  /** Find and PIN-check in one go. Throws on a wrong PIN, counts the attempt. */
  private async findAndCheck(branchId: string, rawCode: string, pin: string, db: Tx = this.prisma as unknown as Tx) {
    const code = tidyCode(rawCode);
    const card = await db.giftCard.findUnique({ where: { branchId_code: { branchId, code } } });
    if (!card) throw new NotFoundException("No such gift card.");
    const now = this.clock.now();
    if (card.lockedUntil && card.lockedUntil > now) {
      throw new BadRequestException("Too many wrong PINs. Try again in a few minutes.");
    }
    if (card.status === "CANCELLED") throw new BadRequestException("That gift card is cancelled.");
    if (card.expiresAt <= now) {
      await db.giftCard.update({ where: { id: card.id }, data: { status: "EXPIRED" } });
      throw new BadRequestException("That gift card has expired.");
    }
    const expected = Buffer.from(card.pinHash, "hex");
    const given = Buffer.from(hashPin(card.code, pin), "hex");
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      const failed = card.failedAttempts + 1;
      const locked = failed >= MAX_FAILED ? new Date(now.getTime() + LOCK_MINUTES * 60 * 1_000) : null;
      await db.giftCard.update({
        where: { id: card.id },
        data: { failedAttempts: failed, lockedUntil: locked },
      });
      throw new BadRequestException("Wrong PIN.");
    }
    if (card.failedAttempts > 0) {
      await db.giftCard.update({ where: { id: card.id }, data: { failedAttempts: 0, lockedUntil: null } });
    }
    return card;
  }

  async balance(branchId: string, code: string, pin: string) {
    const card = await this.findAndCheck(branchId, code, pin);
    return {
      code: card.code,
      balancePaisa: Number(card.balancePaisa),
      expiresAt: card.expiresAt.toISOString(),
    };
  }

  /** What a card would be worth on a given total, without decrementing it. */
  async quote(branchId: string, code: string, pin: string, maxPaisa: number): Promise<number> {
    const card = await this.findAndCheck(branchId, code, pin);
    return Math.max(0, Math.min(Number(card.balancePaisa), Math.max(0, maxPaisa)));
  }

  /** Spend part of a card on an order, inside the order transaction. */
  async spend(db: Tx, params: { branchId: string; code: string; pin: string; orderId: string; amountPaisa: number }): Promise<number> {
    const card = await this.findAndCheck(params.branchId, params.code, params.pin, db);
    const amount = Math.max(0, Math.min(Number(card.balancePaisa), params.amountPaisa));
    if (amount === 0) throw new BadRequestException("That gift card has no balance left.");
    const next = Number(card.balancePaisa) - amount;
    await db.giftCard.update({
      where: { id: card.id },
      data: {
        balancePaisa: BigInt(next),
        status: next === 0 ? "EXHAUSTED" : card.status,
      },
    });
    await db.giftCardEntry.create({
      data: { cardId: card.id, orderId: params.orderId, amountPaisa: BigInt(-amount), reason: "SPEND" },
    });
    return amount;
  }

  async listForAdmin(branchId: string) {
    const cards = await this.prisma.giftCard.findMany({
      where: { branchId },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return cards.map((card) => ({
      id: card.id,
      code: card.code,
      initialPaisa: Number(card.initialPaisa),
      balancePaisa: Number(card.balancePaisa),
      status: card.status,
      expiresAt: card.expiresAt.toISOString(),
      createdAt: card.createdAt.toISOString(),
    }));
  }
}
