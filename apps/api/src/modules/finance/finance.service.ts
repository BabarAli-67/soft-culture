import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  type CashUp,
  type CashUpClose,
  type Expense,
  type ExpenseList,
  type ExpenseQuery,
  type ExpensePaid,
  type ExpenseRule,
  type ExpenseRuleWrite,
  type ExpenseWrite,
  type ProfitView,
  type RangeAsk,
  type Reconciliation,
  type ReconciliationDetail,
  type ReconciliationRow,
  type ReconciliationUpload,
  type Reminder,
  type ReminderList,
  cashDifference,
  dayOf as dayIn,
  profitOf,
  reasonProblem,
  reasonWords,
  repeatingProblem,
  statusOn,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { AuditService } from "../audit/audit.service.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { Clock } from "../shop/clock.js";
import { EARNING, dayOf, stretchOf, toDay } from "./finance.support.js";
import { readStatement } from "./statement.js";

/** Who did it and from where, for the audit trail. */
export interface Hand {
  staff: AccessClaims;
  ip: string;
}

/** How many bills one page of the list holds. */
const PAGE = 50;

/**
 * The money side of the shop: what is in the till, what the payment companies
 * say they sent, what is going out, and what is left at the end.
 *
 * Super admin only, per the blueprint matrix. Every figure is a sum worked out
 * by PostgreSQL over an index rather than rows added up here, for the same
 * reason the dashboard does it: a year of trading is one query either way.
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** The branch, and the timezone its days are counted in. */
  private async where(slug: string): Promise<{ branchId: string; timezone: string }> {
    const branch = await this.prisma.branch.findUnique({
      where: { slug },
      select: { id: true, settings: { select: { timezone: true } } },
    });
    if (branch?.settings == null) throw new NotFoundException("No such branch");
    return { branchId: branch.id, timezone: branch.settings.timezone };
  }

  private today(timezone: string): string {
    return dayIn(this.clock.now(), timezone);
  }

  private async note(hand: Hand, action: string, entity: string, entityId: string, before: unknown, after: unknown): Promise<void> {
    await this.audit.record({
      actorId: hand.staff.userId,
      action,
      entity,
      entityId,
      before: before as Prisma.InputJsonValue,
      after: after as Prisma.InputJsonValue,
      ip: hand.ip,
    });
  }

  /* ------------------------------------------------------- the cash count */

  /**
   * What the till should hold for a day: every order that day whose cash was
   * actually taken. An order still out with a rider is not in the till yet, so
   * it is not expected to be counted.
   */
  private async expectedCash(branchId: string, onDay: string): Promise<{ expectedPaisa: number; orders: number }> {
    const [row] = await this.prisma.$queryRawUnsafe<{ total: bigint | null; orders: bigint }[]>(
      `SELECT COALESCE(SUM("orders"."totalPaisa"), 0) AS "total", COUNT(*) AS "orders"
       FROM "orders"
       JOIN "branches" b ON b."id" = "orders"."branchId"
       JOIN "shop_settings" s ON s."branchId" = b."id"
       WHERE "orders"."branchId" = $1::uuid
         AND "orders"."paymentMethod" = 'COD'
         AND "orders"."paymentStatus" = 'COLLECTED'
         AND ${EARNING}
         AND ("orders"."placedAt" AT TIME ZONE s."timezone")::date = $2::date`,
      branchId,
      onDay,
    );
    return { expectedPaisa: Number(row?.total ?? 0n), orders: Number(row?.orders ?? 0n) };
  }

  /** The last fortnight of days, each with what it should hold and what was counted. */
  async cashUps(slug: string): Promise<{ days: CashUp[] }> {
    const { branchId, timezone } = await this.where(slug);
    const today = this.today(timezone);
    const since = new Date(`${today}T00:00:00Z`);
    since.setUTCDate(since.getUTCDate() - 13);

    const [counted, takings] = await Promise.all([
      this.prisma.cashUp.findMany({
        where: { branchId, onDay: { gte: since } },
        include: { countedBy: { select: { name: true } } },
        orderBy: { onDay: "desc" },
      }),
      this.prisma.$queryRawUnsafe<{ day: Date; total: bigint; orders: bigint }[]>(
        `SELECT ("orders"."placedAt" AT TIME ZONE s."timezone")::date AS "day",
                COALESCE(SUM("orders"."totalPaisa"), 0) AS "total",
                COUNT(*) AS "orders"
         FROM "orders"
         JOIN "shop_settings" s ON s."branchId" = "orders"."branchId"
         WHERE "orders"."branchId" = $1::uuid
           AND "orders"."paymentMethod" = 'COD'
           AND "orders"."paymentStatus" = 'COLLECTED'
           AND ${EARNING}
           AND ("orders"."placedAt" AT TIME ZONE s."timezone")::date >= $2::date
         GROUP BY 1`,
        branchId,
        dayOf(since),
      ),
    ]);

    const byDay = new Map(takings.map((row) => [dayOf(row.day), row]));
    const closed = new Map(counted.map((row) => [dayOf(row.onDay), row]));
    const days: CashUp[] = [];

    for (let back = 0; back < 14; back += 1) {
      const at = new Date(`${today}T00:00:00Z`);
      at.setUTCDate(at.getUTCDate() - back);
      const onDay = dayOf(at);
      const money = byDay.get(onDay);
      const shut = closed.get(onDay);
      const expectedPaisa = shut !== undefined ? Number(shut.expectedPaisa) : Number(money?.total ?? 0n);
      // A day with no cash and no count is not worth a row of its own.
      if (shut === undefined && expectedPaisa === 0) continue;
      days.push({
        id: shut?.id ?? null,
        onDay,
        state: shut?.state ?? "OPEN",
        expectedPaisa,
        orders: Number(money?.orders ?? 0n),
        countedPaisa: shut?.countedPaisa == null ? null : Number(shut.countedPaisa),
        differencePaisa: shut?.differencePaisa == null ? null : Number(shut.differencePaisa),
        reason: shut?.reason ?? null,
        countedBy: shut?.countedBy?.name ?? null,
        countedAt: shut?.countedAt?.toISOString() ?? null,
      });
    }
    return { days };
  }

  /**
   * Close a day's till. The expected figure is worked out here, never sent up
   * from the panel, so a day cannot be closed against a number somebody typed.
   * A difference of any size has to say why, which the database insists on too.
   */
  async closeCashUp(slug: string, body: CashUpClose, hand: Hand): Promise<CashUp> {
    const { branchId, timezone } = await this.where(slug);
    const today = this.today(timezone);
    if (body.onDay > today) throw new BadRequestException("That day has not happened yet.");

    const { expectedPaisa } = await this.expectedCash(branchId, body.onDay);
    const differencePaisa = cashDifference(expectedPaisa, body.countedPaisa);
    const problem = reasonProblem(differencePaisa, body.reason ?? null);
    if (problem !== null) throw new BadRequestException(reasonWords(problem));

    const already = await this.prisma.cashUp.findUnique({ where: { branchId_onDay: { branchId, onDay: toDay(body.onDay) } } });
    if (already?.state === "CLOSED") throw new ConflictException("That day has already been counted.");

    const saved = await this.prisma.cashUp.upsert({
      where: { branchId_onDay: { branchId, onDay: toDay(body.onDay) } },
      create: {
        branchId,
        onDay: toDay(body.onDay),
        state: "CLOSED",
        expectedPaisa: BigInt(expectedPaisa),
        countedPaisa: BigInt(body.countedPaisa),
        differencePaisa: BigInt(differencePaisa),
        reason: body.reason ?? null,
        countedById: hand.staff.userId,
        countedAt: this.clock.now(),
      },
      update: {
        state: "CLOSED",
        expectedPaisa: BigInt(expectedPaisa),
        countedPaisa: BigInt(body.countedPaisa),
        differencePaisa: BigInt(differencePaisa),
        reason: body.reason ?? null,
        countedById: hand.staff.userId,
        countedAt: this.clock.now(),
      },
      include: { countedBy: { select: { name: true } } },
    });

    await this.note(hand, "finance.cash_up", "cash_up", saved.id, null, {
      onDay: body.onDay,
      expectedPaisa,
      countedPaisa: body.countedPaisa,
      differencePaisa,
    });

    const { orders } = await this.expectedCash(branchId, body.onDay);
    return {
      id: saved.id,
      onDay: dayOf(saved.onDay),
      state: saved.state,
      expectedPaisa,
      orders,
      countedPaisa: Number(saved.countedPaisa ?? 0n),
      differencePaisa,
      reason: saved.reason,
      countedBy: saved.countedBy?.name ?? null,
      countedAt: saved.countedAt?.toISOString() ?? null,
    };
  }

  /* ------------------------------------------- the payment company's file */

  async reconciliations(slug: string): Promise<{ imports: Reconciliation[] }> {
    const { branchId } = await this.where(slug);
    const rows = await this.prisma.reconciliation.findMany({
      where: { branchId },
      include: { uploadedBy: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return { imports: rows.map((row) => this.asImport(row)) };
  }

  private asImport(row: {
    id: string;
    provider: string;
    filename: string;
    rowCount: number;
    matched: number;
    unmatched: number;
    disagreeing: number;
    uploadedBy: { name: string } | null;
    createdAt: Date;
  }): Reconciliation {
    return {
      id: row.id,
      provider: row.provider as Reconciliation["provider"],
      filename: row.filename,
      rowCount: row.rowCount,
      matched: row.matched,
      unmatched: row.unmatched,
      disagreeing: row.disagreeing,
      uploadedBy: row.uploadedBy?.name ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /**
   * Read a payment company's file and line it up against our own payments.
   *
   * Every row is matched on the company's own transaction id. A row that finds
   * its payment but disagrees about the money is neither matched nor missing:
   * it goes on its own short list, because that is where real money problems
   * show up. Nothing about a payment is changed by an import — this reads.
   */
  async importStatement(slug: string, body: ReconciliationUpload, hand: Hand): Promise<ReconciliationDetail> {
    const { branchId } = await this.where(slug);
    const fileHash = createHash("sha256").update(body.csv).digest("hex");

    const seen = await this.prisma.reconciliation.findUnique({
      where: { branchId_fileHash: { branchId, fileHash } },
      select: { filename: true, createdAt: true },
    });
    if (seen !== null) {
      throw new ConflictException(
        `That same file was already read in as "${seen.filename}" on ${dayOf(seen.createdAt)}.`,
      );
    }

    const statement = readStatement(body.csv);
    const ids = statement.rows.map((row) => row.providerTxnId);
    const ours = await this.prisma.payment.findMany({
      where: { provider: body.provider, providerTxnId: { in: ids }, order: { branchId } },
      select: { id: true, providerTxnId: true, amountPaisa: true, order: { select: { code: true } } },
    });
    const byTxn = new Map(ours.map((one) => [one.providerTxnId ?? "", one]));

    const lines = statement.rows.map((row) => {
      const payment = byTxn.get(row.providerTxnId);
      if (payment === undefined) {
        return {
          providerTxnId: row.providerTxnId,
          amountPaisa: BigInt(row.amountPaisa),
          providerStatus: row.providerStatus,
          settledOn: row.settledOn === null ? null : toDay(row.settledOn),
          outcome: "UNMATCHED" as const,
          paymentId: null,
          note: "No payment of ours carries that transaction id",
        };
      }
      const oursPaisa = Number(payment.amountPaisa);
      const agrees = oursPaisa === row.amountPaisa;
      return {
        providerTxnId: row.providerTxnId,
        amountPaisa: BigInt(row.amountPaisa),
        providerStatus: row.providerStatus,
        settledOn: row.settledOn === null ? null : toDay(row.settledOn),
        outcome: agrees ? ("MATCHED" as const) : ("DISAGREES" as const),
        paymentId: payment.id,
        note: agrees ? null : `They say ${row.amountPaisa} paisa, our records say ${oursPaisa}`,
      };
    });

    const matched = lines.filter((line) => line.outcome === "MATCHED").length;
    const disagreeing = lines.filter((line) => line.outcome === "DISAGREES").length;
    const unmatched = lines.length - matched - disagreeing;

    const saved = await this.prisma.reconciliation.create({
      data: {
        branchId,
        provider: body.provider,
        filename: body.filename,
        fileHash,
        rowCount: lines.length,
        matched,
        unmatched,
        disagreeing,
        uploadedById: hand.staff.userId,
        rows: { create: lines },
      },
      include: { uploadedBy: { select: { name: true } } },
    });

    await this.note(hand, "finance.reconciled", "reconciliation", saved.id, null, {
      filename: body.filename,
      provider: body.provider,
      rowCount: lines.length,
      matched,
      unmatched,
      disagreeing,
      unreadable: statement.skipped.length,
    });

    return { reconciliation: this.asImport(saved), problems: await this.problems(saved.id) };
  }

  /** The rows worth looking at: what found nothing, and what disagrees. */
  async problems(reconciliationId: string): Promise<ReconciliationRow[]> {
    const rows = await this.prisma.reconciliationRow.findMany({
      where: { reconciliationId, outcome: { in: ["UNMATCHED", "DISAGREES"] } },
      include: { payment: { select: { amountPaisa: true, order: { select: { code: true } } } } },
      orderBy: [{ outcome: "asc" }, { providerTxnId: "asc" }],
      take: 500,
    });
    return rows.map((row) => ({
      id: row.id,
      providerTxnId: row.providerTxnId,
      amountPaisa: Number(row.amountPaisa),
      providerStatus: row.providerStatus,
      settledOn: row.settledOn === null ? null : dayOf(row.settledOn),
      outcome: row.outcome,
      orderCode: row.payment?.order.code ?? null,
      oursPaisa: row.payment == null ? null : Number(row.payment.amountPaisa),
      note: row.note,
    }));
  }

  async reconciliation(slug: string, id: string): Promise<ReconciliationDetail> {
    const { branchId } = await this.where(slug);
    const found = await this.prisma.reconciliation.findFirst({
      where: { id, branchId },
      include: { uploadedBy: { select: { name: true } } },
    });
    if (found === null) throw new NotFoundException("No such import");
    return { reconciliation: this.asImport(found), problems: await this.problems(id) };
  }

  /* --------------------------------------------------------------- bills */

  private asExpense(row: {
    id: string;
    category: string;
    status: string;
    amountPaisa: bigint;
    vendor: string | null;
    note: string | null;
    incurredOn: Date;
    dueOn: Date | null;
    paidOn: Date | null;
    receiptUrl: string | null;
    movementId: string | null;
    rule: { name: string } | null;
    createdBy: { name: string } | null;
    createdAt: Date;
  }, today: string): Expense {
    const dueOn = row.dueOn === null ? null : dayOf(row.dueOn);
    return {
      id: row.id,
      category: row.category as Expense["category"],
      // What it really is today, not what the column last said.
      status: statusOn(row.status as Expense["status"], dueOn, today),
      amountPaisa: Number(row.amountPaisa),
      vendor: row.vendor,
      note: row.note,
      incurredOn: dayOf(row.incurredOn),
      dueOn,
      paidOn: row.paidOn === null ? null : dayOf(row.paidOn),
      receiptUrl: row.receiptUrl,
      ruleName: row.rule?.name ?? null,
      fromRestock: row.movementId !== null,
      createdBy: row.createdBy?.name ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private static readonly WITH = {
    rule: { select: { name: true } },
    createdBy: { select: { name: true } },
  } as const;

  async expenses(slug: string, query: ExpenseQuery): Promise<ExpenseList> {
    const { branchId, timezone } = await this.where(slug);
    const today = this.today(timezone);

    // "Late" is not a column, it is a day having passed, so asking for late
    // bills means asking for unpaid ones whose day has gone.
    const byStatus: Prisma.ExpenseWhereInput =
      query.status === "OVERDUE"
        ? { status: { in: ["DUE", "OVERDUE"] }, dueOn: { lt: toDay(today) } }
        : query.status === "DUE"
          ? { status: { in: ["DUE", "OVERDUE"] }, OR: [{ dueOn: null }, { dueOn: { gte: toDay(today) } }] }
          : query.status === undefined
            ? {}
            : { status: query.status };

    const rows = await this.prisma.expense.findMany({
      where: {
        branchId,
        ...byStatus,
        ...(query.category === undefined ? {} : { category: query.category }),
        ...(query.before === undefined ? {} : { createdAt: { lt: new Date(query.before) } }),
      },
      include: FinanceService.WITH,
      orderBy: { createdAt: "desc" },
      take: PAGE + 1,
    });

    const page = rows.slice(0, PAGE);
    return {
      expenses: page.map((row) => this.asExpense(row, today)),
      nextBefore: rows.length > PAGE ? (page.at(-1)?.createdAt.toISOString() ?? null) : null,
    };
  }

  async addExpense(slug: string, body: ExpenseWrite, hand: Hand): Promise<Expense> {
    const { branchId, timezone } = await this.where(slug);
    const today = this.today(timezone);
    // A bill with a day to pay by is a bill to pay; one already spent is just
    // a record of it. Either way a back-dated day is fine and often right.
    const saved = await this.prisma.expense.create({
      data: {
        branchId,
        category: body.category,
        status: body.dueOn == null ? "PAID" : "DUE",
        amountPaisa: BigInt(body.amountPaisa),
        vendor: body.vendor ?? null,
        note: body.note ?? null,
        incurredOn: toDay(body.incurredOn),
        dueOn: body.dueOn == null ? null : toDay(body.dueOn),
        paidOn: body.dueOn == null ? toDay(body.incurredOn) : null,
        receiptUrl: body.receiptUrl ?? null,
        createdById: hand.staff.userId,
      },
      include: FinanceService.WITH,
    });
    await this.note(hand, "finance.expense_added", "expense", saved.id, null, {
      category: body.category,
      amountPaisa: body.amountPaisa,
      dueOn: body.dueOn ?? null,
    });
    return this.asExpense(saved, today);
  }

  async editExpense(slug: string, id: string, body: ExpenseWrite, hand: Hand): Promise<Expense> {
    const { branchId, timezone } = await this.where(slug);
    const today = this.today(timezone);
    const before = await this.prisma.expense.findFirst({ where: { id, branchId }, include: FinanceService.WITH });
    if (before === null) throw new NotFoundException("No such expense");
    if (before.status === "PAID") throw new ConflictException("A bill that is paid cannot be changed.");

    const saved = await this.prisma.expense.update({
      where: { id },
      data: {
        category: body.category,
        amountPaisa: BigInt(body.amountPaisa),
        vendor: body.vendor ?? null,
        note: body.note ?? null,
        incurredOn: toDay(body.incurredOn),
        dueOn: body.dueOn == null ? null : toDay(body.dueOn),
        receiptUrl: body.receiptUrl ?? null,
        // Confirming a draft is what turns it into a bill to pay.
        status: before.status === "DRAFT" ? "DRAFT" : "DUE",
      },
      include: FinanceService.WITH,
    });
    await this.note(hand, "finance.expense_changed", "expense", id, this.asExpense(before, today), this.asExpense(saved, today));
    return this.asExpense(saved, today);
  }

  /** A draft, usually from a restock, becomes a real bill to pay. */
  async confirmExpense(slug: string, id: string, hand: Hand): Promise<Expense> {
    const { branchId, timezone } = await this.where(slug);
    const today = this.today(timezone);
    const before = await this.prisma.expense.findFirst({ where: { id, branchId } });
    if (before === null) throw new NotFoundException("No such expense");
    if (before.status !== "DRAFT") throw new ConflictException("That is not a draft.");

    const saved = await this.prisma.expense.update({
      where: { id },
      data: { status: "DUE", dueOn: before.dueOn ?? before.incurredOn },
      include: FinanceService.WITH,
    });
    await this.note(hand, "finance.expense_confirmed", "expense", id, { status: "DRAFT" }, { status: "DUE" });
    return this.asExpense(saved, today);
  }

  async payExpense(slug: string, id: string, body: ExpensePaid, hand: Hand): Promise<Expense> {
    const { branchId, timezone } = await this.where(slug);
    const today = this.today(timezone);
    const paidOn = body.paidOn ?? today;
    if (paidOn > today) throw new BadRequestException("That day has not happened yet.");

    const before = await this.prisma.expense.findFirst({ where: { id, branchId } });
    if (before === null) throw new NotFoundException("No such expense");
    if (before.status === "PAID") throw new ConflictException("That bill is already paid.");
    if (before.status === "DRAFT") throw new ConflictException("Confirm the draft before paying it.");

    const [saved] = await this.prisma.$transaction([
      this.prisma.expense.update({
        where: { id },
        data: { status: "PAID", paidOn: toDay(paidOn) },
        include: FinanceService.WITH,
      }),
      // Paying it answers every reminder about it, so nothing nags afterwards.
      this.prisma.reminder.updateMany({ where: { expenseId: id, readAt: null }, data: { readAt: this.clock.now() } }),
    ]);
    await this.note(hand, "finance.expense_paid", "expense", id, { status: before.status }, { status: "PAID", paidOn });
    return this.asExpense(saved, today);
  }

  /* ----------------------------------------------- bills that come round */

  async rules(slug: string): Promise<{ rules: ExpenseRule[] }> {
    const { branchId } = await this.where(slug);
    const rows = await this.prisma.expenseRule.findMany({
      where: { branchId },
      include: { expenses: { orderBy: { periodOn: "desc" }, take: 1, select: { periodOn: true } } },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });
    return {
      rules: rows.map((row) => ({
        id: row.id,
        name: row.name,
        category: row.category as ExpenseRule["category"],
        amountPaisa: Number(row.amountPaisa),
        vendor: row.vendor,
        every: row.every,
        dayOf: row.dayOf,
        startsOn: dayOf(row.startsOn),
        endsOn: row.endsOn === null ? null : dayOf(row.endsOn),
        isActive: row.isActive,
        lastMadeOn: row.expenses[0]?.periodOn == null ? null : dayOf(row.expenses[0].periodOn),
      })),
    };
  }

  async addRule(slug: string, body: ExpenseRuleWrite, hand: Hand): Promise<{ rules: ExpenseRule[] }> {
    const { branchId } = await this.where(slug);
    const problem = repeatingProblem({
      every: body.every,
      dayOf: body.dayOf,
      startsOn: body.startsOn,
      endsOn: body.endsOn ?? null,
    });
    if (problem !== null) {
      throw new BadRequestException(
        problem === "BAD_DAY"
          ? "A monthly bill can fall on the 1st to the 28th, a weekly one on a day of the week."
          : "The last day cannot come before the first.",
      );
    }
    const saved = await this.prisma.expenseRule.create({
      data: {
        branchId,
        name: body.name,
        category: body.category,
        amountPaisa: BigInt(body.amountPaisa),
        vendor: body.vendor ?? null,
        every: body.every,
        dayOf: body.dayOf,
        startsOn: toDay(body.startsOn),
        endsOn: body.endsOn == null ? null : toDay(body.endsOn),
      },
    });
    await this.note(hand, "finance.rule_added", "expense_rule", saved.id, null, body);
    return this.rules(slug);
  }

  async setRuleActive(slug: string, id: string, isActive: boolean, hand: Hand): Promise<{ rules: ExpenseRule[] }> {
    const { branchId } = await this.where(slug);
    const found = await this.prisma.expenseRule.findFirst({ where: { id, branchId }, select: { isActive: true } });
    if (found === null) throw new NotFoundException("No such rule");
    await this.prisma.expenseRule.update({ where: { id }, data: { isActive } });
    await this.note(hand, "finance.rule_switched", "expense_rule", id, { isActive: found.isActive }, { isActive });
    return this.rules(slug);
  }

  /* ------------------------------------------------------- the reminders */

  async reminders(slug: string, unreadOnly = false): Promise<ReminderList> {
    const { branchId } = await this.where(slug);
    const [rows, unread] = await Promise.all([
      this.prisma.reminder.findMany({
        where: { branchId, ...(unreadOnly ? { readAt: null } : {}) },
        include: { expense: { select: { dueOn: true, amountPaisa: true } } },
        orderBy: [{ kind: "asc" }, { onDay: "asc" }],
        take: 50,
      }),
      this.prisma.reminder.count({ where: { branchId, readAt: null } }),
    ]);
    return {
      reminders: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        expenseId: row.expenseId,
        onDay: dayOf(row.onDay),
        body: row.body,
        dueOn: row.expense.dueOn === null ? null : dayOf(row.expense.dueOn),
        amountPaisa: Number(row.expense.amountPaisa),
        readAt: row.readAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })) satisfies Reminder[],
      unread,
    };
  }

  async readReminder(slug: string, id: string, hand: Hand): Promise<ReminderList> {
    const { branchId } = await this.where(slug);
    const found = await this.prisma.reminder.findFirst({ where: { id, branchId }, select: { id: true } });
    if (found === null) throw new NotFoundException("No such reminder");
    await this.prisma.reminder.update({ where: { id }, data: { readAt: this.clock.now() } });
    await this.note(hand, "finance.reminder_read", "reminder", id, null, null);
    return this.reminders(slug);
  }

  async readAllReminders(slug: string, hand: Hand): Promise<ReminderList> {
    const { branchId } = await this.where(slug);
    const { count } = await this.prisma.reminder.updateMany({
      where: { branchId, readAt: null },
      data: { readAt: this.clock.now() },
    });
    await this.note(hand, "finance.reminders_read", "branch", branchId, null, { count });
    return this.reminders(slug);
  }

  /* ------------------------------------------------------------- profit */

  /** Takings and what the drinks cost, over one stretch, in a single pass. */
  private async earned(branchId: string, from: string, to: string): Promise<{ takings: number; cost: number; orders: number }> {
    const [row] = await this.prisma.$queryRawUnsafe<{ takings: bigint | null; cost: bigint | null; orders: bigint }[]>(
      `SELECT COALESCE(SUM(o."totalPaisa"), 0) AS "takings",
              COALESCE(SUM(o."costPaisa"), 0) AS "cost",
              COUNT(*) AS "orders"
       FROM (
         SELECT "orders"."id",
                "orders"."totalPaisa",
                (SELECT COALESCE(SUM((part->>'costPaisa')::bigint), 0)
                 FROM "order_items" oi,
                      LATERAL jsonb_array_elements(COALESCE(oi."materialsSnapshot", '[]'::jsonb)) AS part
                 WHERE oi."orderId" = "orders"."id") AS "costPaisa"
         FROM "orders"
         JOIN "shop_settings" s ON s."branchId" = "orders"."branchId"
         WHERE "orders"."branchId" = $1::uuid
           AND ${EARNING}
           AND ("orders"."placedAt" AT TIME ZONE s."timezone")::date BETWEEN $2::date AND $3::date
       ) o`,
      branchId,
      from,
      to,
    );
    return { takings: Number(row?.takings ?? 0n), cost: Number(row?.cost ?? 0n), orders: Number(row?.orders ?? 0n) };
  }

  /**
   * What went out in a stretch, by category.
   *
   * A bill belongs to the day it was incurred, not the day it was paid, so a
   * month's profit does not swing on when somebody got round to paying the
   * rent. Drafts are left out: they are not debts until somebody confirms them.
   * Stock bought in is left out too — the drinks' own cost already counts it,
   * and counting both would take the coffee off twice.
   */
  private async spent(branchId: string, from: string, to: string): Promise<{ category: string; amountPaisa: number }[]> {
    const rows = await this.prisma.$queryRawUnsafe<{ category: string; total: bigint }[]>(
      `SELECT "category"::text AS "category", COALESCE(SUM("amountPaisa"), 0) AS "total"
       FROM "expenses"
       WHERE "branchId" = $1::uuid
         AND "status" <> 'DRAFT'
         AND "category" <> 'INVENTORY'
         AND "incurredOn" BETWEEN $2::date AND $3::date
       GROUP BY 1
       ORDER BY 2 DESC`,
      branchId,
      from,
      to,
    );
    return rows.map((row) => ({ category: row.category, amountPaisa: Number(row.total) }));
  }

  private async profitOver(branchId: string, from: string, to: string) {
    const [earned, spending] = await Promise.all([this.earned(branchId, from, to), this.spent(branchId, from, to)]);
    const expensesPaisa = spending.reduce((sum, line) => sum + line.amountPaisa, 0);
    return {
      profit: profitOf({ takingsPaisa: earned.takings, costOfDrinksPaisa: earned.cost, expensesPaisa }),
      spending,
      orders: earned.orders,
    };
  }

  async profit(slug: string, ask: RangeAsk): Promise<ProfitView> {
    const { branchId, timezone } = await this.where(slug);
    const stretch = stretchOf(ask, this.clock.now(), timezone);
    const [now, before] = await Promise.all([
      this.profitOver(branchId, stretch.from, stretch.to),
      this.profitOver(branchId, stretch.beforeFrom, stretch.beforeTo),
    ]);

    return {
      from: stretch.from,
      to: stretch.to,
      profit: now.profit,
      before: before.profit,
      spending: now.spending as ProfitView["spending"],
      orders: now.orders,
    };
  }
}
