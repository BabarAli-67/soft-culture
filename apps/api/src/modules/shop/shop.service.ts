import { Injectable, NotFoundException } from "@nestjs/common";
import type { ShopStatusResponse } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "./clock.js";
import { shopStatus } from "./shop-status.js";

/** Prisma returns a time of day as that time on 1 January 1970, UTC. */
const timeOf = (value: Date) => value.toISOString().slice(11, 16);

@Injectable()
export class ShopService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async status(slug: string): Promise<ShopStatusResponse> {
    const branch = await this.prisma.branch.findUnique({
      where: { slug },
      include: { settings: true, hours: true, override: true },
    });
    if (!branch?.settings) throw new NotFoundException(`No branch called "${slug}"`);

    const { settings, hours, override } = branch;
    const schedule = {
      timezone: settings.timezone,
      hours: hours.map(({ weekday, opensAt, closesAt }) => ({ weekday, opensAt: timeOf(opensAt), closesAt: timeOf(closesAt) })),
      override,
      closures: [], // No table stores holidays yet, so HOLIDAY cannot happen until one does.
    };
    // Kitchen load replaces this constant in SC-4.4.
    return { ...shopStatus(schedule, this.clock.now()), busyEtaMinutes: settings.prepTargetMinutes };
  }
}
