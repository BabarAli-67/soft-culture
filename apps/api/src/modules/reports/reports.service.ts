import { Injectable, NotFoundException } from "@nestjs/common";
import {
  averageOrderPaisa,
  beforeOf,
  type ChartPoint,
  changePercent,
  type Dashboard,
  dayOf,
  type LowStockRow,
  type RangeAsk,
  rangeProblem,
  rangeReason,
  type RecentOrder,
  shiftDay,
  type Span,
  spanOf,
  daysOf,
  startOfDay,
  type TopSeller,
} from "@sc/shared";
import { BadRequestException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { UNIT_FROM_DB, amountOf } from "../catalogue/admin/catalogue.support.js";
import { Clock } from "../shop/clock.js";

/**
 * The dashboard's figures. Every one of them is a sum worked out by PostgreSQL
 * over an index, never a list of orders read into memory and added up here: a
 * year of trading is one query either way.
 *
 * Which orders count as takings is decided once, in EARNING below, so the cards,
 * the chart and the top sellers can never disagree with each other.
 */

/** An order that brought money in: placed, not cancelled, not still waiting to be paid. */
const earning = (table: string) =>
  `${table}."placedAt" IS NOT NULL AND ${table}."status" NOT IN ('PENDING_PAYMENT', 'CANCELLED', 'REFUNDED')`;
const EARNING = earning(`"orders"`);
const FINISHED = `'DELIVERED', 'PICKED_UP'`;
const GONE = `'CANCELLED', 'REFUNDED'`;

interface Totals {
  takings: bigint | null;
  orders: bigint;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async dashboard(branch: string, ask: RangeAsk): Promise<Dashboard> {
    const problem = rangeProblem(ask);
    if (problem !== null) throw new BadRequestException({ message: rangeReason(problem), members: { code: "BAD_RANGE" } });

    const found = await this.prisma.branch.findUnique({
      where: { slug: branch },
      select: { id: true, settings: { select: { timezone: true } } },
    });
    if (!found) throw new NotFoundException("No such branch");
    const branchId = found.id;
    const timezone = found.settings?.timezone ?? "Asia/Karachi";
    const now = this.clock.now();

    const { from, to } = daysOf(ask, now, timezone);
    const span = spanOf(ask, now, timezone);
    const before = beforeOf(ask, now, timezone);

    const [sales, mine, earlier, counts, takingsSplit, chart, topSellers, recentOrders, lowStock, money] = await Promise.all([
      this.salesCards(branchId, now, timezone),
      this.totals(branchId, span),
      this.totals(branchId, before),
      this.counts(branchId, span),
      this.takingsSplit(branchId, span),
      this.chart(branchId, span, before, timezone, from, to),
      this.topSellers(branchId, span),
      this.recentOrders(branchId),
      this.lowStock(branchId),
      this.money(branchId, timezone),
    ]);

    const takingsNow = Number(mine.takings ?? 0n);
    const takingsBefore = Number(earlier.takings ?? 0n);
    const ordersNow = Number(mine.orders);

    return {
      from,
      to,
      timezone,
      sales,
      takings: { now: takingsNow, before: takingsBefore, changePercent: changePercent(takingsNow, takingsBefore) },
      orders: { now: ordersNow, before: Number(earlier.orders), changePercent: changePercent(ordersNow, Number(earlier.orders)) },
      counts: { ...counts, averageOrderPaisa: averageOrderPaisa(takingsNow, ordersNow) },
      takingsSplit,
      chart,
      topSellers,
      recentOrders,
      lowStock,
      money,
    };
  }

  /**
   * The bills worth knowing about from the dashboard: how many are coming up,
   * how many are late and what they come to. The reminders themselves are
   * written by the finance job, so this only reads what is already true.
   */
  private async money(branchId: string, timezone: string): Promise<Dashboard["money"]> {
    const today = dayOf(this.clock.now(), timezone);
    const [counted, worries] = await Promise.all([
      this.prisma.$queryRawUnsafe<{ overdue: bigint; dueSoon: bigint; overdueTotal: bigint | null }[]>(
        `SELECT COUNT(*) FILTER (WHERE "dueOn" < $2::date) AS "overdue",
                COUNT(*) FILTER (WHERE "dueOn" >= $2::date) AS "dueSoon",
                COALESCE(SUM("amountPaisa") FILTER (WHERE "dueOn" < $2::date), 0) AS "overdueTotal"
         FROM "expenses"
         WHERE "branchId" = $1::uuid
           AND "status" IN ('DUE', 'OVERDUE')
           AND "dueOn" IS NOT NULL
           AND "dueOn" <= $2::date + 3`,
        branchId,
        today,
      ),
      this.prisma.reminder.findMany({
        where: { branchId, readAt: null },
        select: { id: true, kind: true, body: true, onDay: true },
        orderBy: [{ kind: "asc" }, { onDay: "asc" }],
        take: 5,
      }),
    ]);

    const row = counted[0];
    return {
      dueSoon: Number(row?.dueSoon ?? 0n),
      overdue: Number(row?.overdue ?? 0n),
      overduePaisa: Number(row?.overdueTotal ?? 0n),
      worries: worries.map((one) => ({
        id: one.id,
        kind: one.kind,
        body: one.body,
        onDay: one.onDay.toISOString().slice(0, 10),
      })),
    };
  }

  /** The four cards along the top. One pass over the orders, four sums. */
  private async salesCards(branchId: string, now: Date, timezone: string) {
    const today = spanOf({ range: "today" }, now, timezone);
    const week = spanOf({ range: "7d" }, now, timezone);
    const month = spanOf({ range: "30d" }, now, timezone);

    const [row] = await this.prisma.$queryRaw<{ today: bigint | null; week: bigint | null; month: bigint | null; all: bigint | null }[]>`
      SELECT
        SUM("totalPaisa") FILTER (WHERE "placedAt" >= ${today.start} AND "placedAt" < ${today.end}) AS "today",
        SUM("totalPaisa") FILTER (WHERE "placedAt" >= ${week.start} AND "placedAt" < ${week.end}) AS "week",
        SUM("totalPaisa") FILTER (WHERE "placedAt" >= ${month.start} AND "placedAt" < ${month.end}) AS "month",
        SUM("totalPaisa") AS "all"
      FROM "orders"
      WHERE "branchId" = ${branchId}::uuid AND "placedAt" IS NOT NULL
        AND "status" NOT IN ('PENDING_PAYMENT', 'CANCELLED', 'REFUNDED')
    `;
    return {
      todayPaisa: Number(row?.today ?? 0n),
      last7Paisa: Number(row?.week ?? 0n),
      last30Paisa: Number(row?.month ?? 0n),
      allTimePaisa: Number(row?.all ?? 0n),
    };
  }

  /** What a stretch of time took, and how many orders it took it on. */
  private async totals(branchId: string, span: Span): Promise<Totals> {
    const [row] = await this.prisma.$queryRawUnsafe<Totals[]>(
      `SELECT COALESCE(SUM("totalPaisa"), 0) AS "takings", COUNT(*) AS "orders"
       FROM "orders"
       WHERE "branchId" = $1::uuid AND ${EARNING} AND "placedAt" >= $2 AND "placedAt" < $3`,
      branchId,
      span.start,
      span.end,
    );
    return row ?? { takings: 0n, orders: 0n };
  }

  /** How the orders in the range are getting on. */
  private async counts(branchId: string, span: Span) {
    const [row] = await this.prisma.$queryRawUnsafe<{
      incoming: bigint;
      inProgress: bigint;
      completed: bigint;
      cancelled: bigint;
      refunded: bigint;
    }[]>(
      `SELECT
         COUNT(*) FILTER (WHERE "status" IN ('PLACED', 'PENDING_PAYMENT')) AS "incoming",
         COUNT(*) FILTER (WHERE "status" IN ('PREPARING', 'READY', 'OUT_FOR_DELIVERY')) AS "inProgress",
         COUNT(*) FILTER (WHERE "status" IN (${FINISHED})) AS "completed",
         COUNT(*) FILTER (WHERE "status" = 'CANCELLED') AS "cancelled",
         COUNT(*) FILTER (WHERE "status" = 'REFUNDED') AS "refunded"
       FROM "orders"
       WHERE "branchId" = $1::uuid AND "placedAt" IS NOT NULL AND "placedAt" >= $2 AND "placedAt" < $3`,
      branchId,
      span.start,
      span.end,
    );
    const incoming = Number(row?.incoming ?? 0n);
    const inProgress = Number(row?.inProgress ?? 0n);
    return {
      incoming,
      inProgress,
      pending: incoming + inProgress,
      completed: Number(row?.completed ?? 0n),
      cancelled: Number(row?.cancelled ?? 0n),
      refunded: Number(row?.refunded ?? 0n),
    };
  }

  /** Takings by payment method: cash vs non-cash, plus refunds given. */
  private async takingsSplit(branchId: string, span: Span) {
    const [row] = await this.prisma.$queryRawUnsafe<{
      cash: bigint | null;
      online: bigint | null;
      refunds: bigint | null;
    }[]>(
      `SELECT
         COALESCE(SUM("totalPaisa") FILTER (WHERE "paymentMethod" = 'COD' AND ${EARNING}), 0) AS "cash",
         COALESCE(SUM("totalPaisa") FILTER (WHERE "paymentMethod" <> 'COD' AND ${EARNING}), 0) AS "online",
         COALESCE(SUM("totalPaisa") FILTER (WHERE "status" = 'REFUNDED'), 0) AS "refunds"
       FROM "orders"
       WHERE "branchId" = $1::uuid AND "placedAt" IS NOT NULL AND "placedAt" >= $2 AND "placedAt" < $3`,
      branchId,
      span.start,
      span.end,
    );
    return {
      cashPaisa: Number(row?.cash ?? 0n),
      onlinePaisa: Number(row?.online ?? 0n),
      refundsPaisa: Number(row?.refunds ?? 0n),
    };
  }

  /**
   * One bar a day, against the same day of the stretch before. Days with no
   * orders are still bars, so a quiet Tuesday is visible rather than missing.
   */
  private async chart(branchId: string, span: Span, before: Span, timezone: string, from: string, to: string): Promise<ChartPoint[]> {
    const byDay = async (window: Span) =>
      this.prisma.$queryRawUnsafe<{ day: string; takings: bigint; orders: bigint }[]>(
        `SELECT to_char(("placedAt" AT TIME ZONE $4)::date, 'YYYY-MM-DD') AS "day",
                COALESCE(SUM("totalPaisa"), 0) AS "takings",
                COUNT(*) AS "orders"
         FROM "orders"
         WHERE "branchId" = $1::uuid AND ${EARNING} AND "placedAt" >= $2 AND "placedAt" < $3
         GROUP BY 1
         ORDER BY 1`,
        branchId,
        window.start,
        window.end,
        timezone,
      );

    const [mine, earlier] = await Promise.all([byDay(span), byDay(before)]);
    const takingsOn = new Map(mine.map((row) => [row.day, row]));
    // The stretch before, lined up day for day with this one.
    const beforeOn = new Map(earlier.map((row) => [row.day, row]));

    const points: ChartPoint[] = [];
    const length = Math.round((startOfDay(shiftDay(to, 1), timezone).getTime() - startOfDay(from, timezone).getTime()) / 86_400_000);
    for (let step = 0; step < length; step += 1) {
      const day = shiftDay(from, step);
      const mineRow = takingsOn.get(day);
      const theirs = beforeOn.get(shiftDay(day, -length));
      points.push({
        day,
        takingsPaisa: Number(mineRow?.takings ?? 0n),
        beforePaisa: Number(theirs?.takings ?? 0n),
        orders: Number(mineRow?.orders ?? 0n),
      });
    }
    return points;
  }

  /**
   * What sold, what it brought in, and what it cost to make. The cost comes from
   * the materials written onto each order line when it was placed, so a recipe
   * changed since then cannot rewrite an old month's profit.
   */
  private async topSellers(branchId: string, span: Span): Promise<TopSeller[]> {
    const rows = await this.prisma.$queryRawUnsafe<{ productId: string; name: string; qty: bigint; revenue: bigint; cost: bigint }[]>(
      `SELECT item."productId" AS "productId",
              MIN(item."nameSnapshot") AS "name",
              SUM(item."qty") AS "qty",
              SUM(item."lineTotalPaisa") AS "revenue",
              COALESCE(SUM(item."costPaisa"), 0) AS "cost"
       FROM (
         SELECT oi."productId",
                oi."nameSnapshot",
                oi."qty",
                oi."lineTotalPaisa",
                (SELECT COALESCE(SUM((part->>'costPaisa')::bigint), 0)
                 FROM jsonb_array_elements(COALESCE(oi."materialsSnapshot", '[]'::jsonb)) AS part) AS "costPaisa"
         FROM "order_items" oi
         JOIN "orders" o ON o."id" = oi."orderId"
         WHERE o."branchId" = $1::uuid AND ${earning("o")} AND o."placedAt" >= $2 AND o."placedAt" < $3
       ) AS item
       GROUP BY item."productId"
       ORDER BY "revenue" DESC, "qty" DESC
       LIMIT 10`,
      branchId,
      span.start,
      span.end,
    );

    return rows.map((row) => {
      const revenuePaisa = Number(row.revenue);
      const costPaisa = Number(row.cost);
      const profitPaisa = revenuePaisa - costPaisa;
      return {
        productId: row.productId,
        name: row.name,
        qty: Number(row.qty),
        revenuePaisa,
        costPaisa,
        profitPaisa,
        marginPercent: revenuePaisa === 0 ? null : Math.round((profitPaisa / revenuePaisa) * 1_000) / 10,
      };
    });
  }

  /** The last ten orders, whatever the date filter says: this is the "now" tab. */
  private async recentOrders(branchId: string): Promise<RecentOrder[]> {
    const rows = await this.prisma.order.findMany({
      where: { branchId, placedAt: { not: null } },
      select: { code: true, status: true, totalPaisa: true, placedAt: true, customer: { select: { name: true } } },
      orderBy: { placedAt: "desc" },
      take: 10,
    });
    return rows.map((row) => ({
      code: row.code,
      status: row.status,
      customer: row.customer.name,
      totalPaisa: Number(row.totalPaisa),
      placedAt: row.placedAt?.toISOString() ?? null,
    }));
  }

  /** Whatever has an open warning against it, the emptiest shelf first. */
  private async lowStock(branchId: string): Promise<LowStockRow[]> {
    const rows = await this.prisma.stockAlert.findMany({
      where: { branchId, clearedAt: null },
      select: { raisedAt: true, material: { select: { id: true, name: true, unit: true, onHand: true, lowStockAt: true } } },
      orderBy: { raisedAt: "asc" },
      take: 20,
    });
    return rows
      .map((row) => ({
        materialId: row.material.id,
        name: row.material.name,
        unit: UNIT_FROM_DB[row.material.unit],
        onHand: amountOf(row.material.onHand),
        lowStockAt: amountOf(row.material.lowStockAt),
        since: row.raisedAt.toISOString(),
      }))
      .sort((one, other) => one.onHand - other.onHand);
  }
}
