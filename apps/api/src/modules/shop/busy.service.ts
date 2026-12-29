import { Injectable } from "@nestjs/common";
import { busyEtaMinutes, PREP_SAMPLE_SIZE, rollingPrepMinutes } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "./clock.js";

/** Tickets the kitchen still owes somebody. */
const OPEN = ["PLACED", "PREPARING"] as const;

/**
 * How long the website tells customers to wait, worked out from what the
 * kitchen is actually doing: see the spec. The sum itself is in @sc/shared,
 * so the kitchen screen and the website cannot disagree about it.
 *
 * The answer is held for a few seconds. The storefront header asks often, and
 * a number that changes within the same minute helps nobody.
 */
@Injectable()
export class BusyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  private static readonly HOLD_MS = 10_000;
  private readonly held = new Map<string, { minutes: number; until: number }>();

  async minutes(branchId: string, prepTargetMinutes: number, activeStations: number): Promise<number> {
    const now = this.clock.now().getTime();
    const held = this.held.get(branchId);
    if (held && held.until > now) return held.minutes;

    const [openTickets, averagePrepMinutes] = await Promise.all([
      this.prisma.order.count({ where: { branchId, status: { in: [...OPEN] } } }),
      this.average(branchId, prepTargetMinutes),
    ]);

    const minutes = busyEtaMinutes({ openTickets, averagePrepMinutes, activeStations, prepTargetMinutes });
    this.held.set(branchId, { minutes, until: now + BusyService.HOLD_MS });
    return minutes;
  }

  /** Forgets the held answer, so the next ask is worked out again. */
  forget(branchId: string): void {
    this.held.delete(branchId);
  }

  /** How long the last few drinks took, from when they were started to when they were ready. */
  private async average(branchId: string, prepTargetMinutes: number): Promise<number> {
    const finished = await this.prisma.order.findMany({
      where: { branchId, history: { some: { to: "READY" } } },
      orderBy: { updatedAt: "desc" },
      take: PREP_SAMPLE_SIZE,
      select: { history: { where: { to: { in: ["PREPARING", "READY"] } }, select: { to: true, at: true }, orderBy: { at: "asc" } } },
    });

    const durations = finished.flatMap(({ history }) => {
      const started = history.find((row) => row.to === "PREPARING");
      // The Ready after it, so an order sent back and remade is measured once, properly.
      const ready = started ? history.find((row) => row.to === "READY" && row.at >= started.at) : undefined;
      return started && ready ? [(ready.at.getTime() - started.at.getTime()) / 60_000] : [];
    });

    return rollingPrepMinutes(durations, prepTargetMinutes);
  }
}
