import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";
import { Clock } from "../shop/clock.js";
import { ShopService } from "../shop/shop.service.js";

const SLOT_MINUTES = 15;
const HORIZON_HOURS = 24;

/** The next slots. Each 15 minutes long, capped per shop setting. */
@Injectable()
export class SlotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly shop: ShopService,
  ) {}

  private async branchFor(slug: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { slug },
      select: { id: true, settings: { select: { slotCapacity: true, timezone: true, prepTargetMinutes: true } } },
    });
    if (!branch?.settings) throw new NotFoundException("No such branch");
    return branch as { id: string; settings: NonNullable<typeof branch.settings> };
  }

  /** The next whole slot start after `from`, aligned to :00 :15 :30 :45. */
  private firstSlotAfter(from: Date): Date {
    const next = new Date(from);
    next.setSeconds(0, 0);
    const minutes = next.getMinutes();
    const add = (SLOT_MINUTES - (minutes % SLOT_MINUTES)) % SLOT_MINUTES;
    next.setMinutes(minutes + (add === 0 ? SLOT_MINUTES : add));
    return next;
  }

  async list(slug: string) {
    const branch = await this.branchFor(slug);
    const status = await this.shop.status(slug);
    const now = this.clock.now();

    // Start from whichever is later: the next slot after now, or the shop's next
    // opening if it is currently closed.
    const anchorIso = status.isOpen ? now.toISOString() : status.nextOpenAt;
    if (!anchorIso) return { capacity: branch.settings.slotCapacity, slots: [] };
    const anchor = new Date(anchorIso);
    const start = this.firstSlotAfter(anchor);
    const closesIso = status.closesAt;
    const end = closesIso
      ? new Date(Math.min(new Date(closesIso).getTime(), now.getTime() + HORIZON_HOURS * 60 * 60 * 1_000))
      : new Date(now.getTime() + HORIZON_HOURS * 60 * 60 * 1_000);

    const slotStarts: Date[] = [];
    for (let at = start; at < end; at = new Date(at.getTime() + SLOT_MINUTES * 60 * 1_000)) {
      slotStarts.push(at);
    }
    if (slotStarts.length === 0) return { capacity: branch.settings.slotCapacity, slots: [] };

    const counts = await this.prisma.order.groupBy({
      by: ["scheduledFor"],
      where: {
        branchId: branch.id,
        status: { notIn: ["CANCELLED", "REFUNDED"] },
        scheduledFor: { gte: slotStarts[0], lt: slotStarts[slotStarts.length - 1] },
      },
      _count: { _all: true },
    });
    const taken = new Map(counts.map((row) => [row.scheduledFor?.getTime() ?? 0, row._count._all]));

    return {
      capacity: branch.settings.slotCapacity,
      slots: slotStarts.map((at) => ({
        at: at.toISOString(),
        remaining: Math.max(0, branch.settings.slotCapacity - (taken.get(at.getTime()) ?? 0)),
      })).filter((slot) => slot.remaining > 0),
    };
  }

  async assertAvailable(slug: string, when: Date): Promise<void> {
    const branch = await this.branchFor(slug);
    const now = this.clock.now();
    if (when.getTime() <= now.getTime()) throw new BadRequestException("That time has already passed.");
    // Must start exactly at a 15-minute boundary (:00 :15 :30 :45).
    if (when.getMinutes() % SLOT_MINUTES !== 0 || when.getSeconds() !== 0 || when.getMilliseconds() !== 0) {
      throw new BadRequestException("Pick one of the offered times.");
    }
    const held = await this.prisma.order.count({
      where: {
        branchId: branch.id,
        status: { notIn: ["CANCELLED", "REFUNDED"] },
        scheduledFor: when,
      },
    });
    if (held >= branch.settings.slotCapacity) throw new BadRequestException("That slot is full. Pick another time.");
  }
}
