import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { PhoneCodeResponse } from "@sc/shared";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { Clock } from "../shop/clock.js";
import { CodeSender } from "./code-sender.js";
import { CodeNotSentException, PhoneCodeException, PhoneCodeNotNeededException, TooManyCodesException } from "./payment.problems.js";

const MINUTE = 60_000;
const VALID_FOR = 5 * MINUTE;
const MAX_GUESSES = 3;
/** At most three codes per phone in ten minutes, so nobody can flood a stranger's phone. */
const WINDOW = 10 * MINUTE;
const MAX_CODES = 3;
const KEEP = 24 * 60 * MINUTE;

@Injectable()
export class PhoneCodesService {
  private readonly logger = new Logger(PhoneCodesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly sender: CodeSender,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async send(slug: string, phone: string): Promise<PhoneCodeResponse> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { settings: { select: { codOtpRequired: true } } } });
    if (!branch?.settings) throw new NotFoundException("No such branch");
    if (!branch.settings.codOtpRequired) throw new PhoneCodeNotNeededException();
    return this.issue(phone);
  }

  /** The same code flow as `send`, without the cash-on-delivery gate: used for the shop's own sign-in. */
  async sendDirect(phone: string): Promise<PhoneCodeResponse> {
    return this.issue(phone);
  }

  private async issue(phone: string): Promise<PhoneCodeResponse> {

    const now = this.clock.now();
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const { id } = await this.prisma.$transaction(async (db) => {
      // One request at a time per phone, or two at once could both see "two sent so far".
      await db.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${phone}))`;
      await db.phoneCode.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP) } } });
      const recent = await db.phoneCode.count({ where: { phoneE164: phone, createdAt: { gt: new Date(now.getTime() - WINDOW) } } });
      if (recent >= MAX_CODES) throw new TooManyCodesException();
      return db.phoneCode.create({
        data: { phoneE164: phone, codeHash: this.hash(phone, code), createdAt: now, expiresAt: new Date(now.getTime() + VALID_FOR) },
      });
    });

    try {
      await this.sender.send(phone, code);
    } catch (error) {
      this.logger.error(`A phone code was not sent: ${(error as Error).message}`);
      await this.prisma.phoneCode.delete({ where: { id } });
      throw new CodeNotSentException();
    }
    return { validForSeconds: VALID_FOR / 1_000 };
  }

  /**
   * Checks the newest code for this phone and returns its id for `consume`. Every guess
   * is counted before it is compared, so guessing in parallel gives no extra tries.
   */
  async check(phone: string, code: string | undefined): Promise<string> {
    if (!code) throw new PhoneCodeException("PHONE_CODE_REQUIRED");
    const newest = await this.prisma.phoneCode.findFirst({ where: { phoneE164: phone }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (!newest) throw new PhoneCodeException("PHONE_CODE_WRONG");
    const { count } = await this.prisma.phoneCode.updateMany({
      where: { id: newest.id, consumedAt: null, expiresAt: { gt: this.clock.now() }, attempts: { lt: MAX_GUESSES } },
      data: { attempts: { increment: 1 } },
    });
    const right = timingSafeEqual(Buffer.from(newest.codeHash), Buffer.from(this.hash(phone, code)));
    if (count !== 1 || !right) throw new PhoneCodeException("PHONE_CODE_WRONG");
    return newest.id;
  }

  /** Uses the code up, in the same transaction as the order it belongs to. */
  async consume(db: Prisma.TransactionClient, id: string): Promise<void> {
    const { count } = await db.phoneCode.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: this.clock.now() } });
    if (count !== 1) throw new PhoneCodeException("PHONE_CODE_WRONG");
  }

  private hash(phone: string, code: string): string {
    return createHmac("sha256", this.env.JWT_ACCESS_SECRET).update(`phone-code:${phone}:${code}`).digest("hex");
  }
}
