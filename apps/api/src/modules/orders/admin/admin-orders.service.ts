import { Injectable, NotFoundException } from "@nestjs/common";
import {
  type AdminOrderDetail,
  type AdminOrderListQuery,
  type AdminOrderListResponse,
  type AdminOrderRow,
  assertPaymentTransition,
  nextStatuses,
  type OrderStatus,
  type Permission,
  type PaymentStatus,
  triggerFor,
} from "@sc/shared";
import { PrismaService } from "../../../database/prisma.service.js";
import { Prisma } from "../../../generated/prisma/client.js";
import { AuditService } from "../../audit/audit.service.js";
import { NotAllowedException } from "../../auth/auth.problems.js";
import type { AccessClaims } from "../../auth/tokens.service.js";
import { RbacService } from "../../rbac/rbac.service.js";
import { Clock } from "../../shop/clock.js";
import { OrderMovedException } from "../order.problems.js";
import { OrdersService } from "../orders.service.js";
import { IllegalMoveException, OrderChangedException, WrongOrderException } from "./admin-orders.problems.js";
import { dayRange } from "./days.js";

/** Everything the drawer shows, in one read. */
const DETAIL = {
  items: { orderBy: { id: "asc" }, include: { addOns: { orderBy: { id: "asc" } } } },
  history: { orderBy: [{ at: "asc" }, { id: "asc" }] },
  payments: { orderBy: [{ createdAt: "asc" }] },
  customer: { select: { name: true, phoneE164: true } },
  _count: { select: { items: true } },
} satisfies Prisma.OrderInclude;

type DetailRow = Prisma.OrderGetPayload<{ include: typeof DETAIL }>;

/** The order's own address, as the checkout stored it: one line, as it was typed. */
interface StoredAddress {
  text?: unknown;
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** An order code as the customer reads it out: case and spaces do not matter. */
const asCode = (input: string) => input.trim().toUpperCase().replace(/\s+/g, "");

/** Statuses an order can never be forced out of: the money has already settled. */
const SETTLED: readonly OrderStatus[] = ["CANCELLED", "REFUNDED"];

/** The few fields the action log keeps, so before and after read at a glance. */
interface OrderSnapshot extends Record<string, string | number | null> {
  code: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  riderName: string | null;
  version: number;
}

@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly orders: OrdersService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
  ) {}

  async list(branch: string, query: AdminOrderListQuery): Promise<AdminOrderListResponse> {
    const { id: branchId, timezone } = await this.branch(branch);
    const where = await this.filter(branchId, timezone, query);

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        include: DETAIL,
        // Newest first, and the id breaks ties so that paging never repeats a row.
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    return {
      rows: rows.map((row) => this.row(row)),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }

  async detail(branch: string, code: string): Promise<AdminOrderDetail> {
    return await this.describe(await this.read(branch, code));
  }

  /** PLACED → PREPARING: the counter has seen the order and the kitchen may start. */
  async accept(branch: string, code: string, staff: AccessClaims, version: number, ip: string | null): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code, version);
    if (order.status !== "PLACED") {
      throw new IllegalMoveException(order.status, "PREPARING", "Only an order that has just been placed can be accepted");
    }
    return this.moveAndTell(branch, order, "PREPARING", staff, version, ip, "order.accepted");
  }

  /** The next step in the usual order of things, whichever one the screen asked for. */
  async advance(branch: string, code: string, to: OrderStatus, staff: AccessClaims, version: number, ip: string | null): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code, version);
    return this.moveAndTell(branch, order, to, staff, version, ip, "order.status_changed");
  }

  /** Out of the usual order, with a reason. Managers and above only. */
  async override(
    branch: string,
    code: string,
    to: OrderStatus,
    reason: string,
    staff: AccessClaims,
    version: number,
    ip: string | null,
  ): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code, version);
    if (order.status === to) throw new IllegalMoveException(order.status, to, "The order is already there");
    if (SETTLED.includes(order.status)) {
      throw new IllegalMoveException(order.status, to, "A cancelled or refunded order cannot be moved again");
    }
    // A refund moves money, so it goes through the refund button and nowhere else.
    if (to === "REFUNDED") throw new IllegalMoveException(order.status, to, "Use the refund button, so the payment is settled too");

    const before = this.snapshot(order);
    await this.orders.move(code, to, "orders.override_status", { actorId: staff.userId, expectedVersion: version, reason, force: true });
    return this.after(branch, code, staff, ip, "order.status_overridden", before, reason);
  }

  /** Writes the rider's name on the order, and takes a ready delivery out. */
  async assignRider(branch: string, code: string, riderName: string, staff: AccessClaims, version: number, ip: string | null): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code, version);
    if (order.type !== "DELIVERY") throw new WrongOrderException("A pickup order has no rider");
    if (SETTLED.includes(order.status)) throw new WrongOrderException("This order is finished with");

    const before = this.snapshot(order);
    const changed = await this.prisma.order.updateMany({
      where: { id: order.id, version },
      data: { riderName, version: { increment: 1 } },
    });
    if (changed.count === 0) throw new OrderMovedException();

    // Handing it over is also what takes a ready order out of the door.
    if (order.status === "READY") {
      await this.orders.move(code, "OUT_FOR_DELIVERY", "delivery.assign", {
        actorId: staff.userId,
        expectedVersion: version + 1,
        reason: `Taken out by ${riderName}`,
      });
    }
    return this.after(branch, code, staff, ip, "order.rider_assigned", before, null);
  }

  async cancel(branch: string, code: string, reason: string, staff: AccessClaims, version: number, ip: string | null): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code, version);
    const before = this.snapshot(order);
    // assertTransition inside move refuses a delivered order, which can only be refunded.
    await this.orders.move(code, "CANCELLED", "orders.cancel", { actorId: staff.userId, expectedVersion: version, reason });
    return this.after(branch, code, staff, ip, "order.cancelled", before, reason);
  }

  /** Puts the order and its payment to REFUNDED together, or neither. */
  async refund(branch: string, code: string, reason: string, staff: AccessClaims, version: number, ip: string | null): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code, version);
    // Throws when there is nothing to give back: an unpaid order, or one already refunded.
    assertPaymentTransition(order.paymentStatus, "REFUNDED");
    const before = this.snapshot(order);

    await this.orders.move(code, "REFUNDED", "orders.refund", { actorId: staff.userId, expectedVersion: version, reason });
    // The money side, after the status move has been allowed. Bumps the version again
    // so a screen that saw only the first change still has to read the order afresh.
    await this.prisma.order.update({ where: { id: order.id }, data: { paymentStatus: "REFUNDED", version: { increment: 1 } } });
    await this.prisma.payment.updateMany({
      where: { orderId: order.id, status: { in: ["PAID", "COLLECTED"] } },
      data: { status: "REFUNDED", updatedAt: this.clock.now() },
    });
    return this.after(branch, code, staff, ip, "order.refunded", before, reason);
  }

  /** The cashier has the cash in hand. */
  async collectCash(branch: string, code: string, staff: AccessClaims, version: number, ip: string | null): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code, version);
    if (order.paymentMethod !== "COD") throw new WrongOrderException("This order was not paid in cash");
    assertPaymentTransition(order.paymentStatus, "COLLECTED");

    const before = this.snapshot(order);
    const changed = await this.prisma.order.updateMany({
      where: { id: order.id, version },
      data: { paymentStatus: "COLLECTED", version: { increment: 1 } },
    });
    if (changed.count === 0) throw new OrderMovedException();
    await this.prisma.payment.updateMany({ where: { orderId: order.id, status: "COD_PENDING" }, data: { status: "COLLECTED", updatedAt: this.clock.now() } });
    return this.after(branch, code, staff, ip, "order.cash_collected", before, null);
  }

  /**
   * Asks for the receipt to go out again. Nothing is sent yet: the ways of
   * reaching a customer arrive in . The request is logged so that the
   * trail shows who asked and when.
   */
  async resendReceipt(branch: string, code: string, staff: AccessClaims, ip: string | null): Promise<AdminOrderDetail> {
    const order = await this.read(branch, code);
    await this.audit.record({
      actorId: staff.userId,
      action: "order.receipt_resent",
      entity: "order",
      entityId: order.id,
      before: { code: order.code },
      after: { code: order.code, sent: false, waitingFor: "" },
      ip,
    });
    return await this.describe(order);
  }

  // ---------------------------------------------------------------- helpers

  /** Reads the order, and refuses at once when the screen is out of date. */
  private async read(branch: string, code: string, expectedVersion?: number): Promise<DetailRow> {
    const { id: branchId } = await this.branch(branch);
    const order = await this.prisma.order.findFirst({ where: { branchId, code: asCode(code) }, include: DETAIL });
    if (!order) throw new NotFoundException("No order has that code");
    if (expectedVersion !== undefined && expectedVersion !== order.version) throw new OrderChangedException(await this.describe(order));
    return order;
  }

  private async branch(slug: string): Promise<{ id: string; timezone: string }> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true, settings: { select: { timezone: true } } } });
    if (!branch) throw new NotFoundException("No branch has that name");
    return { id: branch.id, timezone: branch.settings?.timezone ?? "Asia/Karachi" };
  }

  private async filter(branchId: string, timezone: string, query: AdminOrderListQuery): Promise<Prisma.OrderWhereInput> {
    const where: Prisma.OrderWhereInput = { branchId };
    if (query.status) where.status = query.status;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.paymentMethod) where.paymentMethod = query.paymentMethod;
    if (query.type) where.type = query.type;

    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: dayRange(query.from, timezone).start } : {}),
        ...(query.to ? { lt: dayRange(query.to, timezone).end } : {}),
      };
    }

    const q = query.q?.trim();
    if (q) {
      const digits = q.replace(/\D/g, "");
      where.OR = [
        { code: { equals: asCode(q) } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        // Only when the person typed digits, or every search would match every phone.
        ...(digits.length >= 3 ? [{ customer: { phoneE164: { contains: digits } } }] : []),
      ];
    }
    return where;
  }

  /** The move itself, with the right the move needs checked against this person. */
  private async moveAndTell(
    branch: string,
    order: DetailRow,
    to: OrderStatus,
    staff: AccessClaims,
    version: number,
    ip: string | null,
    action: string,
  ): Promise<AdminOrderDetail> {
    const trigger = triggerFor(order.status, to, order.type);
    if (trigger === null) {
      throw new IllegalMoveException(order.status, to, `An order cannot go from ${order.status} to ${to}`);
    }
    // "system" moves belong to the server: a verified payment, an expiry job.
    if (trigger === "system") throw new NotAllowedException();
    await this.assertMay(staff, trigger);

    const before = this.snapshot(order);
    await this.orders.move(order.code, to, trigger, { actorId: staff.userId, expectedVersion: version });
    return this.after(branch, order.code, staff, ip, action, before, null);
  }

  /**
   * Checks one right against the database rather than the pass, because a role
   * may have changed in the fifteen minutes the pass is good for.
   */
  private async assertMay(staff: AccessClaims, permission: Permission): Promise<void> {
    const allowed = await this.rbac.permissionsOf(staff.role);
    if (!allowed.includes(permission)) throw new NotAllowedException();
  }

  /** Reads the order again, writes the action log, and answers with what is now true. */
  private async after(
    branch: string,
    code: string,
    staff: AccessClaims,
    ip: string | null,
    action: string,
    before: OrderSnapshot,
    reason: string | null,
  ): Promise<AdminOrderDetail> {
    const fresh = await this.read(branch, code);
    await this.audit.record({
      actorId: staff.userId,
      action,
      entity: "order",
      entityId: fresh.id,
      before,
      after: { ...this.snapshot(fresh), ...(reason === null ? {} : { reason }) },
      ip,
    });
    return await this.describe(fresh);
  }

  /** What the action log keeps on either side of a change. No personal data. */
  private snapshot(order: DetailRow): OrderSnapshot {
    return {
      code: order.code,
      status: order.status,
      paymentStatus: order.paymentStatus,
      riderName: order.riderName,
      version: order.version,
    };
  }

  /** Staff ids to names, for the history. One read however long the history is. */
  private async names(actorIds: (string | null)[]): Promise<Map<string, string>> {
    const ids = [...new Set(actorIds.filter((id): id is string => id !== null))];
    if (ids.length === 0) return new Map();
    const staff = await this.prisma.staffUser.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    return new Map(staff.map((person) => [person.id, person.name]));
  }

  private row(order: DetailRow): AdminOrderRow {
    return {
      code: order.code,
      type: order.type,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      totalPaisa: Number(order.totalPaisa),
      customerName: order.customer.name,
      phoneTail: order.customer.phoneE164.slice(-4),
      riderName: order.riderName,
      tableNumber: order.tableNumber,
      itemCount: order._count.items,
      items: order.items.map((item) => ({ name: item.nameSnapshot, qty: item.qty })),
      placedAt: order.placedAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      version: order.version,
    };
  }

  private async describe(order: DetailRow): Promise<AdminOrderDetail> {
    const address = (order.address ?? null) as StoredAddress | null;
    const names = await this.names(order.history.map((row) => row.actorId));
    return {
      ...this.row(order),
      phone: order.customer.phoneE164,
      notes: order.notes,
      scheduledFor: order.scheduledFor?.toISOString() ?? null,
      address: address === null ? null : { text: text(address.text) ?? "", lat: order.lat === null ? null : Number(order.lat), lng: order.lng === null ? null : Number(order.lng) },
      distanceKm: order.distanceKm === null ? null : Number(order.distanceKm),
      subtotalPaisa: Number(order.subtotalPaisa),
      discountPaisa: Number(order.discountPaisa),
      deliveryFeePaisa: Number(order.deliveryFeePaisa),
      taxPaisa: Number(order.taxPaisa),
      items: order.items.map((item) => ({
        name: item.nameSnapshot,
        qty: item.qty,
        unitPricePaisa: Number(item.unitPricePaisa),
        lineTotalPaisa: Number(item.lineTotalPaisa),
        addOns: item.addOns.map((addOn) => ({ name: addOn.nameSnapshot, pricePaisa: Number(addOn.pricePaisa) })),
        note: item.note,
      })),
      payments: order.payments.map((payment) => ({
        provider: payment.provider,
        status: payment.status,
        amountPaisa: Number(payment.amountPaisa),
        reference: payment.reference,
        at: payment.createdAt.toISOString(),
      })),
      history: order.history.map((row) => ({
        from: row.from,
        to: row.to,
        at: row.at.toISOString(),
        by: row.actorId === null ? "system" : (names.get(row.actorId) ?? "a former member of staff"),
        reason: row.reason,
      })),
      nextStatuses: nextStatuses(order.status, order.type),
    };
  }
}
