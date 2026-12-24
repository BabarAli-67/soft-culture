import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { assertTransition } from "@sc/shared";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { Clock } from "../shop/clock.js";

const EVERY = 60_000;
const BATCH = 100;

/**
 * Once a minute, cancels orders nobody paid for within PAYMENT_TIMEOUT_MINUTES. The
 * database is the queue: nothing is lost in a restart, and several servers can run it
 * together. A FLAGGED order is left alone, because money came in and a person must decide.
 */
@Injectable()
export class UnpaidOrdersJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(UnpaidOrdersJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      // A slow round is never joined by a second one.
      this.running ??= this.round().finally(() => (this.running = undefined));
    }, EVERY).unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /** Returns how many orders it cancelled. */
  async run(): Promise<number> {
    const now = this.clock.now();
    const minutes = this.env.PAYMENT_TIMEOUT_MINUTES;
    const overdue: Prisma.OrderWhereInput = {
      status: "PENDING_PAYMENT",
      paymentStatus: { in: ["UNPAID", "FAILED"] },
      createdAt: { lte: new Date(now.getTime() - minutes * 60_000) },
    };
    const orders = await this.prisma.order.findMany({ where: overdue, select: { id: true, type: true }, orderBy: { createdAt: "asc" }, take: BATCH });

    let cancelled = 0;
    for (const { id, type } of orders) {
      assertTransition("PENDING_PAYMENT", "CANCELLED", "system", type);
      await this.prisma.$transaction(async (db) => {
        // The conditions again, on the row itself: it may have been paid for a moment ago.
        const { count } = await db.order.updateMany({ where: { id, ...overdue }, data: { status: "CANCELLED", version: { increment: 1 } } });
        if (count === 0) return;
        await db.orderStatusHistory.create({
          data: { orderId: id, from: "PENDING_PAYMENT", to: "CANCELLED", at: now, reason: `Not paid within ${minutes} minutes` },
        });
        cancelled += 1;
      });
    }
    return cancelled;
  }

  private async round(): Promise<void> {
    try {
      const cancelled = await this.run();
      if (cancelled > 0) this.logger.log(`Cancelled ${cancelled} unpaid orders`);
    } catch (error) {
      // The next round is a minute away and will find the same orders.
      this.logger.error(`Unpaid orders were not checked: ${(error as Error).name}`);
    }
  }
}
