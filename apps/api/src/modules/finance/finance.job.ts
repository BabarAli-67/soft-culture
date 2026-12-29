import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import {
  dayOf as dayIn,
  dueOf,
  periodsDue,
  reminderFor,
  reminderWords,
  statusOn,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "../shop/clock.js";
import { dayOf, toDay } from "./finance.support.js";

/** How often the bills are looked at. Often enough that a day never slips past. */
const EVERY = 15 * 60_000;

/** Rupees, for a reminder somebody has to read. */
const rupees = (paisa: number): string =>
  `Rs ${(paisa / 100).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;

/**
 * Makes the bills that come round again, and writes the reminders about them.
 *
 * Running this five times in a row does exactly what running it once does.
 * That is not a promise this code keeps by being careful: a bill is written
 * with the period it is for, and the database holds one expense per rule per
 * period, so a second attempt loses to a unique index rather than making a
 * second rent. The same holds for a reminder: one per bill, per kind, per day.
 * Two servers racing each other end at the same place for the same reason.
 */
@Injectable()
export class FinanceJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(FinanceJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    void this.kick();
    this.timer = setInterval(() => void this.kick(), EVERY).unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** One sweep. A sweep already in flight is joined, not doubled. */
  async kick(): Promise<void> {
    if (this.stopped) return;
    this.running ??= this.round()
      .catch((wrong: unknown) => this.logger.error({ message: "The bills sweep failed", wrong }))
      .finally(() => (this.running = undefined));
    await this.running;
  }

  private async round(): Promise<void> {
    const branches = await this.prisma.branch.findMany({
      select: { id: true, settings: { select: { timezone: true } } },
    });
    for (const branch of branches) {
      if (this.stopped) return;
      const timezone = branch.settings?.timezone;
      if (timezone === undefined) continue;
      const today = dayIn(this.clock.now(), timezone);
      await this.makeBills(branch.id, today);
      await this.writeReminders(branch.id, today);
    }
  }

  /**
   * Every rule that has a period due and no bill for it yet gets one.
   *
   * The insert names the period, and the database refuses a second bill for
   * the same rule and period, so the race is settled there rather than here.
   */
  async makeBills(branchId: string, today: string): Promise<number> {
    const rules = await this.prisma.expenseRule.findMany({ where: { branchId, isActive: true } });
    let made = 0;

    for (const rule of rules) {
      const periods = periodsDue(
        {
          every: rule.every,
          dayOf: rule.dayOf,
          startsOn: dayOf(rule.startsOn),
          endsOn: rule.endsOn === null ? null : dayOf(rule.endsOn),
        },
        today,
      );
      for (const periodOn of periods) {
        const dueOn = dueOf({ every: rule.every, dayOf: rule.dayOf, startsOn: dayOf(rule.startsOn), endsOn: null }, periodOn);
        const { count } = await this.prisma.expense.createMany({
          data: [
            {
              branchId,
              category: rule.category,
              status: "DUE",
              amountPaisa: rule.amountPaisa,
              vendor: rule.vendor,
              note: `${rule.name}, made by its repeating rule`,
              incurredOn: toDay(dueOn),
              dueOn: toDay(dueOn),
              ruleId: rule.id,
              periodOn: toDay(periodOn),
            },
          ],
          // The second run of the day finds the bill already there and leaves it.
          skipDuplicates: true,
        });
        made += count;
      }
    }
    if (made > 0) this.logger.log({ message: "Made repeating bills", branchId, made });
    return made;
  }

  /**
   * Writes a reminder for every bill that has become worth chasing today.
   *
   * Three days out it is worth mentioning; the day after its own day it is
   * late. Both are written once and kept until somebody reads them, so a
   * reminder is never missed between one visit to the panel and the next.
   */
  async writeReminders(branchId: string, today: string): Promise<number> {
    const bills = await this.prisma.expense.findMany({
      where: { branchId, status: { in: ["DUE", "OVERDUE"] }, dueOn: { not: null } },
      select: { id: true, status: true, dueOn: true, amountPaisa: true, vendor: true, note: true, category: true },
      take: 500,
    });

    let written = 0;
    for (const bill of bills) {
      const dueOn = bill.dueOn === null ? null : dayOf(bill.dueOn);
      const want = reminderFor({ dueOn, status: statusOn(bill.status, dueOn, today) }, today);
      if (want === null || dueOn === null) continue;

      const name = bill.vendor ?? bill.note ?? bill.category;
      const { count } = await this.prisma.reminder.createMany({
        data: [
          {
            branchId,
            kind: want.kind,
            expenseId: bill.id,
            onDay: toDay(want.onDay),
            body: reminderWords(want.kind, name, dueOn, rupees(Number(bill.amountPaisa))),
          },
        ],
        // One reminder per bill, per kind, per day, whatever the sweep does.
        skipDuplicates: true,
      });
      written += count;

      // The column follows the day, so a list read straight from the database
      // tells the same story as a list read through the API.
      if (want.kind === "OVERDUE" && bill.status !== "OVERDUE") {
        await this.prisma.expense.update({ where: { id: bill.id }, data: { status: "OVERDUE" } });
      }
    }
    if (written > 0) this.logger.log({ message: "Wrote reminders", branchId, written });
    return written;
  }
}
