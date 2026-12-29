import { Injectable, NotFoundException } from "@nestjs/common";
import {
  type KdsBoard,
  KDS_COLUMNS,
  type KdsColumn,
  type KdsTicket,
  type OrderStatus,
  type OrderType,
  UNDO_GRACE_SECONDS,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Prisma } from "../../generated/prisma/client.js";
import { AuditService } from "../audit/audit.service.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { OrderEvents } from "../orders/order.events.js";
import { OrderMovedException } from "../orders/order.problems.js";
import { OrdersService } from "../orders/orders.service.js";
import { BusyService } from "../shop/busy.service.js";
import { Clock } from "../shop/clock.js";
import { NothingToUndoException, TicketMovedException } from "./kds.problems.js";

/** Everything a ticket shows, in one read. */
const TICKET = {
  items: { orderBy: { id: "asc" }, include: { addOns: { orderBy: { id: "asc" } } } },
} satisfies Prisma.OrderInclude;

type TicketRow = Prisma.OrderGetPayload<{ include: typeof TICKET }>;

/** Where one tap sends a ticket, for each column and each kind of order. */
function nextColumn(status: OrderStatus, type: OrderType): OrderStatus | null {
  if (status === "PLACED") return "PREPARING";
  if (status === "PREPARING") return "READY";
  // A ready pickup is handed over at the counter. A ready delivery waits for a
  // rider, which is the delivery screen's job, so the kitchen leaves it alone.
  if (status === "READY" && type === "PICKUP") return "PICKED_UP";
  return null;
}

@Injectable()
export class KdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
    private readonly busy: BusyService,
    private readonly events: OrderEvents,
  ) {}

  /** Everything the kitchen still has to do, oldest first. */
  async board(slug: string): Promise<KdsBoard> {
    const branch = await this.branch(slug);
    const tickets = await this.prisma.order.findMany({
      where: { branchId: branch.id, status: { in: [...KDS_COLUMNS] } },
      include: TICKET,
      // Oldest first: the person who has waited longest is made first.
      orderBy: [{ placedAt: "asc" }, { createdAt: "asc" }],
    });

    const started = await this.startTimes(tickets.map((ticket) => ticket.id));
    const now = this.clock.now();

    return {
      tickets: tickets.map((ticket) => this.describe(ticket, started.get(ticket.id) ?? null, branch.prepTargetMinutes, now)),
      prepTargetMinutes: branch.prepTargetMinutes,
      serverTime: now.toISOString(),
      busyEtaMinutes: await this.busy.minutes(branch.id, branch.prepTargetMinutes, branch.activeStations),
    };
  }

  /**
   * One tap. Answers with the ticket where it now is, or nothing when it has
   * left the board, and says how long the tap can still be taken back.
   */
  async advance(slug: string, code: string, from: KdsColumn, staff: AccessClaims, ip: string | null): Promise<{ ticket: KdsTicket | null; undoUntil: Date }> {
    const branch = await this.branch(slug);
    const ticket = await this.read(branch.id, code);
    // The board taps a column, not a version: if the ticket has moved on since
    // the screen drew it, the tap belonged to a ticket that is no longer there.
    if (ticket.status !== from) throw new TicketMovedException();

    const to = nextColumn(ticket.status, ticket.type);
    if (to === null) throw new TicketMovedException();

    await this.orders.move(code, to, "kds.advance", { actorId: staff.userId, expectedVersion: ticket.version });
    this.busy.forget(branch.id);
    await this.audit.record({
      actorId: staff.userId,
      action: "kds.advanced",
      entity: "order",
      entityId: ticket.id,
      before: { code: ticket.code, status: ticket.status },
      after: { code: ticket.code, status: to },
      ip,
    });

    return { ticket: await this.ticketNow(branch.id, code), undoUntil: new Date(this.clock.now().getTime() + UNDO_GRACE_SECONDS * 1_000) };
  }

  /**
   * Takes the last tap back: the ticket goes where it was and the history row
   * goes away, so the order's own story never shows a move that did not happen.
   * Only the person who tapped, only within the grace window, and only while
   * nothing else has happened to the order since.
   */
  async undo(slug: string, code: string, staff: AccessClaims, ip: string | null): Promise<KdsTicket | null> {
    const branch = await this.branch(slug);
    const ticket = await this.read(branch.id, code);

    const last = await this.prisma.orderStatusHistory.findFirst({ where: { orderId: ticket.id }, orderBy: [{ at: "desc" }, { id: "desc" }] });
    if (!last || last.from === null) throw new NothingToUndoException("There is nothing on this ticket to take back");
    if (last.actorId !== staff.userId) throw new NothingToUndoException("Only the person who moved it can take it back");
    if (last.to !== ticket.status) throw new NothingToUndoException("This ticket has moved again since");
    if (this.clock.now().getTime() - last.at.getTime() > UNDO_GRACE_SECONDS * 1_000) {
      throw new NothingToUndoException("That was too long ago to take back");
    }

    const back = last.from;
    await this.prisma.$transaction(async (db) => {
      const changed = await db.order.updateMany({
        where: { id: ticket.id, version: ticket.version },
        data: { status: back, version: { increment: 1 } },
      });
      if (changed.count === 0) throw new OrderMovedException();
      await db.orderStatusHistory.delete({ where: { id: last.id } });
    });

    this.busy.forget(branch.id);
    // Every other screen, and the customer's page, hears this and reads again.
    this.events.emit("order.moved", { branchId: branch.id, orderId: ticket.id, code, from: ticket.status, to: back, at: this.clock.now() });
    await this.audit.record({
      actorId: staff.userId,
      action: "kds.undone",
      entity: "order",
      entityId: ticket.id,
      before: { code: ticket.code, status: ticket.status },
      after: { code: ticket.code, status: back },
      ip,
    });

    return this.ticketNow(branch.id, code);
  }

  // ---------------------------------------------------------------- helpers

  private async branch(slug: string): Promise<{ id: string; prepTargetMinutes: number; activeStations: number }> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true, settings: { select: { prepTargetMinutes: true, activeStations: true } } } });
    if (!branch?.settings) throw new NotFoundException("No branch has that name");
    return { id: branch.id, prepTargetMinutes: branch.settings.prepTargetMinutes, activeStations: branch.settings.activeStations };
  }

  private async read(branchId: string, code: string): Promise<TicketRow> {
    const ticket = await this.prisma.order.findFirst({ where: { branchId, code }, include: TICKET });
    if (!ticket) throw new NotFoundException("No order has that code");
    return ticket;
  }

  /** The ticket as it now stands, or nothing when it has left the board. */
  private async ticketNow(branchId: string, code: string): Promise<KdsTicket | null> {
    const ticket = await this.prisma.order.findFirst({ where: { branchId, code }, include: TICKET });
    if (!ticket || !KDS_COLUMNS.includes(ticket.status as KdsColumn)) return null;
    const started = await this.startTimes([ticket.id]);
    return this.describe(ticket, started.get(ticket.id) ?? null);
  }

  /** When each ticket was started, from its history. One read for the whole board. */
  private async startTimes(orderIds: string[]): Promise<Map<string, Date>> {
    if (orderIds.length === 0) return new Map();
    const rows = await this.prisma.orderStatusHistory.findMany({
      where: { orderId: { in: orderIds }, to: "PREPARING" },
      select: { orderId: true, at: true },
      orderBy: { at: "asc" },
    });
    const started = new Map<string, Date>();
    // The first time it was started: a ticket taken back and started again
    // still shows the kitchen how long it has really been on.
    for (const row of rows) if (!started.has(row.orderId)) started.set(row.orderId, row.at);
    return started;
  }

  private describe(ticket: TicketRow, startedAt: Date | null, prepTargetMinutes = 0, now: Date = new Date()): KdsTicket {
    // A scheduled ticket is "later" until the prep window opens.
    const scheduled = ticket.scheduledFor ?? null;
    const releaseAt = scheduled ? new Date(scheduled.getTime() - prepTargetMinutes * 60 * 1_000) : null;
    const later = releaseAt !== null && now.getTime() < releaseAt.getTime();
    return {
      code: ticket.code,
      type: ticket.type,
      status: ticket.status as KdsColumn,
      placedAt: (ticket.placedAt ?? ticket.createdAt).toISOString(),
      startedAt: startedAt?.toISOString() ?? null,
      items: ticket.items.map((item) => ({
        name: item.nameSnapshot,
        qty: item.qty,
        addOns: item.addOns.map((addOn) => addOn.nameSnapshot),
        note: item.note,
      })),
      notes: ticket.notes,
      totalPaisa: Number(ticket.totalPaisa),
      version: ticket.version,
      scheduledFor: scheduled?.toISOString() ?? null,
      later,
    };
  }
}
