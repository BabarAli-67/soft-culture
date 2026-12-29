import { Injectable, NotFoundException } from "@nestjs/common";
import type { ShopStatusResponse } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { BusyService } from "./busy.service.js";
import { Clock } from "./clock.js";
import { shopStatus } from "./shop-status.js";
import { startOfDay, shiftDay } from "@sc/shared";

/** Prisma returns a time of day as that time on 1 January 1970, UTC. */
const timeOf = (value: Date) => value.toISOString().slice(11, 16);
/** And a plain date as midnight UTC on that day. */
const day = (value: Date) => value.toISOString().slice(0, 10);

@Injectable()
export class ShopService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly busy: BusyService,
  ) {}

  async status(slug: string): Promise<ShopStatusResponse> {
    const branch = await this.prisma.branch.findUnique({
      where: { slug },
      include: { settings: true, hours: true, override: true, closures: true },
    });
    if (!branch?.settings) throw new NotFoundException(`No branch called "${slug}"`);

    const { settings, hours, override, closures } = branch;
    const schedule = {
      timezone: settings.timezone,
      hours: hours.map(({ weekday, opensAt, closesAt }) => ({ weekday, opensAt: timeOf(opensAt), closesAt: timeOf(closesAt) })),
      override,
      // A closure covers whole days where the shop is, both ends included.
      closures: closures.map(({ startsOn, endsOn }) => ({
        startsAt: startOfDay(day(startsOn), settings.timezone),
        endsAt: startOfDay(shiftDay(day(endsOn), 1), settings.timezone),
      })),
    };
    const busyEtaMinutes = await this.busy.minutes(branch.id, settings.prepTargetMinutes, settings.activeStations);
    return { ...shopStatus(schedule, this.clock.now()), busyEtaMinutes };
  }
}
