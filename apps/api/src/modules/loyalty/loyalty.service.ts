import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/** The ledger from . Every row is signed: +1 for earn, −stampsPerReward for
 *  redeem, and reversals have the opposite sign. Balance = Σ stamps for a customer. */
@Injectable()
export class LoyaltyService {
  constructor(private readonly prisma: PrismaService) {}

  async balanceFor(customerId: string): Promise<number> {
    const aggregate = await this.prisma.loyaltyEntry.aggregate({
      where: { customerId },
      _sum: { stamps: true },
    });
    return aggregate._sum.stamps ?? 0;
  }

  /** Called inside the order transaction when the customer spends a reward. */
  async redeem(db: Tx, params: { customerId: string; branchId: string; orderId: string; stamps: number }): Promise<void> {
    await db.loyaltyEntry.create({
      data: {
        customerId: params.customerId,
        branchId: params.branchId,
        orderId: params.orderId,
        stamps: -params.stamps,
        reason: "REDEEM",
      },
    });
  }

  /** On DELIVERED or PICKED_UP. Idempotent: if already earned for this order, does nothing. */
  async earn(orderId: string): Promise<void> {
    const existing = await this.prisma.loyaltyEntry.findFirst({
      where: { orderId, reason: "EARN" },
      select: { id: true },
    });
    if (existing) return;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, branchId: true, customerId: true },
    });
    if (!order) return;
    await this.prisma.loyaltyEntry.create({
      data: {
        customerId: order.customerId,
        branchId: order.branchId,
        orderId: order.id,
        stamps: 1,
        reason: "EARN",
      },
    });
  }

  /** On CANCELLED or REFUNDED: reverse every ledger row this order wrote. */
  async reverseFor(orderId: string): Promise<void> {
    const rows = await this.prisma.loyaltyEntry.findMany({
      where: { orderId, reason: { in: ["EARN", "REDEEM"] } },
      select: { id: true, customerId: true, branchId: true, stamps: true, reason: true },
    });
    if (rows.length === 0) return;
    await this.prisma.loyaltyEntry.createMany({
      data: rows.map((row) => ({
        customerId: row.customerId,
        branchId: row.branchId,
        orderId,
        stamps: -row.stamps,
        reason: `REVERSE_${row.reason}`,
      })),
    });
  }
}
