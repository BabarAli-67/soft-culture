import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { OrderStatus } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Prisma } from "../../generated/prisma/client.js";

const ACTIVE_RIDER_STATUSES: OrderStatus[] = ["READY", "OUT_FOR_DELIVERY"];

interface Coord { lat: number; lng: number }

@Injectable()
export class RidersService {
  constructor(private readonly prisma: PrismaService) {}

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such branch");
    return branch.id;
  }

  async orderIdByCode(branchId: string, code: string): Promise<string> {
    const order = await this.prisma.order.findFirst({ where: { branchId, code }, select: { id: true } });
    if (!order) throw new NotFoundException("No order with that code");
    return order.id;
  }

  async findByPhone(branchId: string, phoneE164: string) {
    return this.prisma.rider.findUnique({ where: { branchId_phoneE164: { branchId, phoneE164 } } });
  }

  async listForAdmin(branchId: string) {
    const riders = await this.prisma.rider.findMany({
      where: { branchId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        phoneE164: true,
        active: true,
        orders: {
          where: { status: { in: ACTIVE_RIDER_STATUSES } },
          select: { id: true },
          take: 1,
        },
      },
    });
    return riders.map(({ orders, ...rider }) => ({ ...rider, busy: orders.length > 0 }));
  }

  async createRider(branchId: string, input: { name: string; phone: string; active: boolean }) {
    try {
      return await this.prisma.rider.create({
        data: { branchId, name: input.name, phoneE164: input.phone, active: input.active },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new BadRequestException("A rider with that phone is already saved.");
      }
      throw error;
    }
  }

  async updateRider(id: string, input: { name: string; phone: string; active: boolean }) {
    return this.prisma.rider.update({ where: { id }, data: { name: input.name, phoneE164: input.phone, active: input.active } });
  }

  /** Attach a free rider to an order that is ready to go out. */
  async assign(orderId: string, riderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, status: true, type: true, branchId: true },
    });
    if (!order) throw new NotFoundException("No such order");
    if (order.type !== "DELIVERY") throw new BadRequestException("Only a delivery can be given to a rider");
    if (order.status !== "READY" && order.status !== "OUT_FOR_DELIVERY") {
      throw new BadRequestException("That order is not ready to go out yet");
    }
    const rider = await this.prisma.rider.findUnique({ where: { id: riderId }, select: { id: true, active: true, branchId: true } });
    if (!rider || !rider.active || rider.branchId !== order.branchId) {
      throw new BadRequestException("That rider cannot take this order");
    }
    await this.prisma.order.update({ where: { id: orderId }, data: { riderId } });
  }

  /** Orders the signed-in rider still has in hand. */
  async ordersForRider(riderId: string) {
    const rider = await this.prisma.rider.findUnique({ where: { id: riderId }, select: { id: true } });
    if (!rider) throw new NotFoundException("No such rider");
    const rows = await this.prisma.order.findMany({
      where: {
        riderId,
        status: { in: ACTIVE_RIDER_STATUSES },
      },
      orderBy: [{ scheduledFor: "asc" }, { placedAt: "asc" }, { id: "asc" }],
      select: {
        code: true,
        status: true,
        type: true,
        totalPaisa: true,
        paymentMethod: true,
        paymentStatus: true,
        address: true,
        lat: true,
        lng: true,
        scheduledFor: true,
        customer: { select: { name: true, phoneE164: true } },
        items: { orderBy: { id: "asc" }, take: 5, select: { nameSnapshot: true } },
      },
    });
    return rows.map((row) => ({
      code: row.code,
      status: row.status as "READY" | "OUT_FOR_DELIVERY",
      type: "DELIVERY" as const,
      totalPaisa: Number(row.totalPaisa),
      paymentMethod: row.paymentMethod,
      paymentStatus: row.paymentStatus,
      address: (row.address as { text?: string } | null)?.text ?? null,
      lat: row.lat ? Number(row.lat) : null,
      lng: row.lng ? Number(row.lng) : null,
      customerName: row.customer.name,
      customerPhone: row.customer.phoneE164,
      scheduledFor: row.scheduledFor?.toISOString() ?? null,
      itemsPreview: row.items.map((item) => item.nameSnapshot),
    }));
  }

  /** The rider's view of one of their orders, to drive the status change. */
  async getRiderOrder(riderId: string, orderCode: string) {
    const order = await this.prisma.order.findUnique({
      where: { code: orderCode },
      select: { id: true, riderId: true, status: true, type: true, paymentMethod: true, paymentStatus: true },
    });
    if (!order || order.riderId !== riderId) throw new NotFoundException("That order is not yours.");
    return order;
  }

  /** The rider has the cash in hand. Mirrors the admin cash-collected flow. */
  async collectCashForRider(orderId: string): Promise<void> {
    await this.prisma.$transaction(async (db) => {
      const order = await db.order.findUnique({
        where: { id: orderId },
        select: { id: true, paymentMethod: true, paymentStatus: true, version: true },
      });
      if (!order) throw new NotFoundException("No such order");
      if (order.paymentMethod !== "COD") throw new BadRequestException("That order was not paid in cash.");
      if (order.paymentStatus === "COLLECTED") return;
      if (order.paymentStatus !== "COD_PENDING") throw new BadRequestException("That order cannot be marked collected now.");
      await db.order.update({
        where: { id: orderId },
        data: { paymentStatus: "COLLECTED", version: { increment: 1 } },
      });
      await db.payment.updateMany({
        where: { orderId, status: "COD_PENDING" },
        data: { status: "COLLECTED", updatedAt: new Date() },
      });
    });
  }

  /** Save the rider's latest position for an order in flight. */
  async pingLocation(riderId: string, orderCode: string, where: Coord): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { code: orderCode },
      select: { id: true, riderId: true, status: true },
    });
    if (!order || order.riderId !== riderId) throw new NotFoundException("That order is not yours.");
    if (order.status !== "OUT_FOR_DELIVERY") {
      throw new BadRequestException("That order is not out for delivery.");
    }
    await this.prisma.riderLocation.upsert({
      where: { riderId },
      update: { orderId: order.id, lat: where.lat as unknown as number, lng: where.lng as unknown as number },
      create: { riderId, orderId: order.id, lat: where.lat as unknown as number, lng: where.lng as unknown as number },
    });
  }

  /** The latest position for an order whose status is OUT_FOR_DELIVERY, or null. */
  async locationForOrder(orderId: string): Promise<{ lat: number; lng: number; updatedAt: Date } | null> {
    const row = await this.prisma.riderLocation.findFirst({
      where: { orderId },
      select: { lat: true, lng: true, updatedAt: true },
    });
    if (!row) return null;
    return { lat: Number(row.lat), lng: Number(row.lng), updatedAt: row.updatedAt };
  }
}
