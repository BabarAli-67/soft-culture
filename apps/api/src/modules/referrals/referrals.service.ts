import { randomBytes } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import { REFERRAL_REWARD_PAISA } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Prisma } from "../../generated/prisma/client.js";
import { GiftCardsService } from "../gift-cards/gift-cards.service.js";

type Tx = Prisma.TransactionClient;

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function freshCode(): string {
  const bytes = randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHABET[(bytes[i] ?? 0) % ALPHABET.length];
  return out;
}

@Injectable()
export class ReferralsService {
  constructor(private readonly prisma: PrismaService, private readonly giftCards: GiftCardsService) {}

  /** Make a code for this customer on demand; keep the one they already have. */
  async ensureCode(customerId: string): Promise<string> {
    const current = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { referralCode: true } });
    if (current?.referralCode) return current.referralCode;
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = freshCode();
      try {
        await this.prisma.customer.update({ where: { id: customerId }, data: { referralCode: code } });
        return code;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
        throw error;
      }
    }
    throw new BadRequestException("Could not pick a fresh referral code.");
  }

  /** Attach a code the new customer typed on sign-up. The cheating check runs here. */
  async apply(newCustomerId: string, rawCode: string, context: { ip?: string; deviceId?: string }): Promise<void> {
    const code = rawCode.trim().toUpperCase();
    const inviter = await this.prisma.customer.findUnique({ where: { referralCode: code }, select: { id: true, branchId: true, phoneE164: true, signupIp: true, signupDeviceId: true } });
    if (!inviter) throw new BadRequestException("That referral code is not valid.");
    const self = await this.prisma.customer.findUnique({ where: { id: newCustomerId }, select: { id: true, branchId: true, phoneE164: true } });
    if (!self) throw new BadRequestException("Sign up first.");
    if (self.id === inviter.id) throw new BadRequestException("You can't refer yourself.");
    // Same phone root (last 10 digits ignore country code variants) is the
    // easiest signal; same device id or same signup IP both block the pair too.
    const root = (phone: string) => phone.replace(/\D/g, "").slice(-10);
    if (root(self.phoneE164) === root(inviter.phoneE164)) {
      throw new BadRequestException("That phone number has already been invited.");
    }
    if (context.deviceId && inviter.signupDeviceId && context.deviceId === inviter.signupDeviceId) {
      throw new BadRequestException("That device has already been used.");
    }
    if (context.ip && inviter.signupIp && context.ip === inviter.signupIp) {
      throw new BadRequestException("That address has already been used.");
    }
    await this.prisma.customer.update({
      where: { id: newCustomerId },
      data: {
        referredByCustomerId: inviter.id,
        signupIp: context.ip ?? null,
        signupDeviceId: context.deviceId ?? null,
      },
    });
  }

  /** Called after an order flips to DELIVERED for the first time. Idempotent. */
  async rewardIfFirstDelivery(db: Tx, params: { orderId: string; customerId: string; branchId: string }): Promise<void> {
    const customer = await db.customer.findUnique({
      where: { id: params.customerId },
      select: { id: true, referredByCustomerId: true, referralRewardedAt: true },
    });
    if (!customer || !customer.referredByCustomerId || customer.referralRewardedAt) return;

    // First delivered order: look for any other order of this customer that has
    // already been DELIVERED earlier. If there is one, this is not the first.
    const earlierDelivered = await db.order.findFirst({
      where: {
        customerId: params.customerId,
        status: "DELIVERED",
        id: { not: params.orderId },
      },
      select: { id: true },
    });
    if (earlierDelivered) return;

    // Mark rewarded first, so a double-event cannot double-pay.
    const claimed = await db.customer.updateMany({
      where: { id: params.customerId, referralRewardedAt: null },
      data: { referralRewardedAt: new Date() },
    });
    if (claimed.count === 0) return;

    // Each side gets a one-shot gift card. Done outside the transaction (uses
    // its own retry on code-collision); the mark-rewarded above means a double
    // payout does not happen even if the gift card call races.
    void this.payBoth(params.branchId, params.customerId, customer.referredByCustomerId);
  }

  private async payBoth(branchId: string, friendId: string, inviterId: string): Promise<void> {
    for (const customerId of [friendId, inviterId]) {
      try {
        const customer = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { phoneE164: true } });
        if (!customer) continue;
        await this.giftCards.buy(branchId, {
          amountPaisa: REFERRAL_REWARD_PAISA,
          recipientPhone: customer.phoneE164,
        });
      } catch {
        // A failed gift card issue is logged by the gift-card service; the
        // reward is marked paid either way, so manual repair stays manual.
      }
    }
  }
}
