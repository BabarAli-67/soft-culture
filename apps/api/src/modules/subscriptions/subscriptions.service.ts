import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { Prisma } from "../../generated/prisma/client.js";
import { Clock } from "../shop/clock.js";

type Tx = Prisma.TransactionClient;

@Injectable()
export class SubscriptionsService {
  constructor(private readonly prisma: PrismaService, private readonly clock: Clock) {}

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such branch");
    return branch.id;
  }

  async listPlans(branchId: string, onlyActive = false) {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { branchId, ...(onlyActive ? { isActive: true } : {}) },
      orderBy: { createdAt: "asc" },
    });
    return plans.map((plan) => ({
      id: plan.id,
      slug: plan.slug,
      name: plan.name,
      description: plan.description,
      kind: plan.kind as "BEANS" | "CUPS",
      pricePaisa: Number(plan.pricePaisa),
      periodDays: plan.periodDays,
      cupsIncluded: plan.cupsIncluded,
      autoCharge: plan.autoCharge,
      isActive: plan.isActive,
    }));
  }

  async createPlan(branchId: string, input: {
    slug: string;
    name: string;
    description: string;
    kind: "BEANS" | "CUPS";
    pricePaisa: number;
    periodDays: number;
    cupsIncluded: number | null;
    autoCharge: boolean;
    isActive: boolean;
  }) {
    if (input.kind === "CUPS" && (input.cupsIncluded === null || input.cupsIncluded <= 0)) {
      throw new BadRequestException("A cup pass needs cupsIncluded");
    }
    if (input.kind === "BEANS" && input.cupsIncluded !== null) {
      throw new BadRequestException("A beans plan has no cupsIncluded");
    }
    return this.prisma.subscriptionPlan.create({
      data: {
        branchId,
        slug: input.slug,
        name: input.name,
        description: input.description,
        kind: input.kind,
        pricePaisa: BigInt(input.pricePaisa),
        periodDays: input.periodDays,
        cupsIncluded: input.cupsIncluded,
        autoCharge: input.autoCharge,
        isActive: input.isActive,
      },
    });
  }

  async updatePlan(id: string, input: {
    slug: string;
    name: string;
    description: string;
    kind: "BEANS" | "CUPS";
    pricePaisa: number;
    periodDays: number;
    cupsIncluded: number | null;
    autoCharge: boolean;
    isActive: boolean;
  }) {
    return this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        slug: input.slug,
        name: input.name,
        description: input.description,
        kind: input.kind,
        pricePaisa: BigInt(input.pricePaisa),
        periodDays: input.periodDays,
        cupsIncluded: input.cupsIncluded,
        autoCharge: input.autoCharge,
        isActive: input.isActive,
      },
    });
  }

  /** The active subscriptions the signed-in customer has. */
  async forCustomer(customerId: string) {
    const rows = await this.prisma.subscription.findMany({
      where: { customerId, status: "ACTIVE" },
      orderBy: { startedAt: "desc" },
      include: { plan: { select: { name: true, kind: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      planName: row.plan.name,
      kind: row.plan.kind as "BEANS" | "CUPS",
      status: row.status as "ACTIVE" | "CANCELLED" | "EXPIRED",
      startedAt: row.startedAt.toISOString(),
      periodEndsAt: row.periodEndsAt.toISOString(),
      nextRenewalAt: row.nextRenewalAt?.toISOString() ?? null,
      cupsRemaining: row.cupsRemaining,
      autoRenew: row.autoRenew,
    }));
  }

  /** Buy a plan: creates a Subscription row and returns the renewal channel. */
  async buy(branchId: string, customerId: string, planId: string): Promise<{ subscriptionId: string; renewal: { kind: "AUTO" | "LINK"; url?: string } }> {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { id: planId, branchId, isActive: true },
    });
    if (!plan) throw new NotFoundException("That plan is not for sale.");
    const now = this.clock.now();
    const periodEndsAt = new Date(now.getTime() + plan.periodDays * 24 * 60 * 60 * 1_000);
    const subscription = await this.prisma.subscription.create({
      data: {
        branchId,
        customerId,
        planId: plan.id,
        startedAt: now,
        periodEndsAt,
        nextRenewalAt: plan.autoCharge ? periodEndsAt : null,
        cupsRemaining: plan.kind === "CUPS" ? plan.cupsIncluded : null,
        autoRenew: plan.autoCharge,
      },
    });
    return {
      subscriptionId: subscription.id,
      renewal: plan.autoCharge
        ? { kind: "AUTO" }
        : { kind: "LINK", url: `/subscriptions/${subscription.id}/renew` },
    };
  }

  /** Does this customer have a cup to spend right now? */
  async activeCupsSubscription(customerId: string): Promise<{ id: string; perCupPaisa: number } | null> {
    const row = await this.prisma.subscription.findFirst({
      where: {
        customerId,
        status: "ACTIVE",
        plan: { kind: "CUPS" },
        cupsRemaining: { gt: 0 },
        periodEndsAt: { gt: this.clock.now() },
      },
      include: { plan: true },
      orderBy: { startedAt: "desc" },
    });
    if (!row || !row.plan.cupsIncluded) return null;
    return {
      id: row.id,
      perCupPaisa: Math.floor(Number(row.plan.pricePaisa) / row.plan.cupsIncluded),
    };
  }

  /** Called inside the order transaction when the customer spends a cup. */
  async spendCup(db: Tx, subscriptionId: string): Promise<void> {
    const changed = await db.subscription.updateMany({
      where: { id: subscriptionId, status: "ACTIVE", cupsRemaining: { gt: 0 } },
      data: { cupsRemaining: { decrement: 1 } },
    });
    // The CHECK on cups_non_negative in the migration means the database refuses
    // to take a cup below zero; the conditional WHERE above stops it before
    // that, so a second concurrent request simply changes nothing and the
    // caller refuses the order.
    if (changed.count === 0) throw new BadRequestException("That subscription has no cups left.");
    // If this emptied the pass, mark it EXPIRED so the next quote cannot offer it.
    await db.subscription.updateMany({
      where: { id: subscriptionId, cupsRemaining: 0 },
      data: { status: "EXPIRED" },
    });
  }
}
