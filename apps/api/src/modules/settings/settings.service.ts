import { Injectable, NotFoundException } from "@nestjs/common";
import type { Brand, Closure, ClosureWrite, OpenNow, OrderSettingsSnapshot, Settings, Template, TemplateWrite, Trading, WeeklyHours } from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { AuditService } from "../audit/audit.service.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { StorefrontService } from "../catalogue/admin/storefront.service.js";
import { Clock } from "../shop/clock.js";

/** Who did it and from where, for the audit trail. */
export interface Hand {
  staff: AccessClaims;
  ip: string;
}

/** Prisma gives a time of day as that time on 1 January 1970, and a date as midnight. */
const timeOf = (value: Date) => value.toISOString().slice(11, 16);
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
/** And takes them back the same way. */
const toTime = (value: string) => new Date(`1970-01-01T${value}:00Z`);
const toDay = (value: string) => new Date(`${value}T00:00:00Z`);

/**
 * Everything the shop can change about itself: the brand, the hours, what it
 * charges and how it talks to customers. Super admin only, per the blueprint
 * matrix, and every change is written to the audit trail.
 *
 * Changing a setting never reaches back: each order keeps a copy of the rules
 * it was placed under (see `snapshot` below), so an old receipt always adds up.
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly storefront: StorefrontService,
  ) {}

  private async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (branch === null) throw new NotFoundException("No such branch");
    return branch.id;
  }

  /** Everything, in one read, for the settings screen. */
  async read(slug: string): Promise<Settings> {
    const branch = await this.prisma.branch.findUnique({
      where: { slug },
      include: { settings: true, hours: { orderBy: [{ weekday: "asc" }, { opensAt: "asc" }] }, override: true, closures: { orderBy: { startsOn: "asc" } }, templates: true },
    });
    if (!branch?.settings) throw new NotFoundException("No such branch");
    const { settings } = branch;

    return {
      timezone: settings.timezone,
      currency: settings.currency,
      brand: {
        branchName: branch.name,
        brandName: settings.brandName,
        outletAddress: settings.outletAddress,
        outletPhone: settings.outletPhone,
        supportEmail: settings.supportEmail,
        lat: branch.lat === null ? null : Number(branch.lat),
        lng: branch.lng === null ? null : Number(branch.lng),
      },
      trading: {
        taxBps: settings.taxBps,
        deliveryRatePaisa: Number(settings.deliveryRatePaisa),
        maxRadiusKm: Number(settings.maxRadiusKm),
        minDeliveryFeePaisa: settings.minDeliveryFeePaisa === null ? null : Number(settings.minDeliveryFeePaisa),
        freeDeliveryOverPaisa: settings.freeDeliveryOverPaisa === null ? null : Number(settings.freeDeliveryOverPaisa),
        paymentMethods: settings.paymentMethods,
        codCapPaisa: Number(settings.codCapPaisa),
        codOtpRequired: settings.codOtpRequired,
        prepTargetMinutes: settings.prepTargetMinutes,
        activeStations: settings.activeStations,
        deductionTrigger: settings.deductionTrigger,
        stockReservePercent: settings.stockReservePercent,
        tableCount: settings.tableCount,
      },
      hours: branch.hours.map((row) => ({ weekday: row.weekday, opensAt: timeOf(row.opensAt), closesAt: timeOf(row.closesAt) })),
      closures: branch.closures.map((row) => ({ id: row.id, startsOn: dayOf(row.startsOn), endsOn: dayOf(row.endsOn), reason: row.reason })),
      templates: branch.templates
        .map((row) => ({ event: row.event, channel: row.channel, body: row.body, isActive: row.isActive }) as Template)
        .sort((one, other) => one.event.localeCompare(other.event) || one.channel.localeCompare(other.channel)),
      openNow: branch.override === null ? null : { isOpen: branch.override.isOpen, until: branch.override.until?.toISOString() ?? null },
    };
  }

  /**
   * The rules an order is placed under, kept on the order itself. Read once at
   * placement; nothing here is ever looked up again afterwards.
   */
  async snapshot(branchId: string): Promise<OrderSettingsSnapshot | null> {
    const row = await this.prisma.shopSettings.findUnique({ where: { branchId } });
    if (!row) return null;
    return {
      taxBps: row.taxBps,
      deliveryRatePaisa: Number(row.deliveryRatePaisa),
      minDeliveryFeePaisa: row.minDeliveryFeePaisa === null ? null : Number(row.minDeliveryFeePaisa),
      freeDeliveryOverPaisa: row.freeDeliveryOverPaisa === null ? null : Number(row.freeDeliveryOverPaisa),
      codCapPaisa: Number(row.codCapPaisa),
      codOtpRequired: row.codOtpRequired,
      prepTargetMinutes: row.prepTargetMinutes,
      currency: row.currency,
      timezone: row.timezone,
      brandName: row.brandName,
    };
  }

  /* -------------------------------------------------------------- writing */

  async saveBrand(slug: string, body: Brand, hand: Hand): Promise<Settings> {
    const branchId = await this.branchId(slug);
    const before = await this.read(slug);
    await this.prisma.$transaction([
      this.prisma.branch.update({ where: { id: branchId }, data: { name: body.branchName, lat: body.lat, lng: body.lng } }),
      this.prisma.shopSettings.update({
        where: { branchId },
        data: { brandName: body.brandName, outletAddress: body.outletAddress, outletPhone: body.outletPhone, supportEmail: body.supportEmail },
      }),
    ]);
    return this.done(slug, hand, "settings.brand_changed", branchId, before.brand, body);
  }

  async saveTrading(slug: string, body: Trading, hand: Hand): Promise<Settings> {
    const branchId = await this.branchId(slug);
    const before = await this.read(slug);
    await this.prisma.shopSettings.update({
      where: { branchId },
      data: {
        taxBps: body.taxBps,
        deliveryRatePaisa: BigInt(body.deliveryRatePaisa),
        maxRadiusKm: body.maxRadiusKm.toFixed(2),
        minDeliveryFeePaisa: body.minDeliveryFeePaisa === null ? null : BigInt(body.minDeliveryFeePaisa),
        freeDeliveryOverPaisa: body.freeDeliveryOverPaisa === null ? null : BigInt(body.freeDeliveryOverPaisa),
        paymentMethods: body.paymentMethods,
        codCapPaisa: BigInt(body.codCapPaisa),
        codOtpRequired: body.codOtpRequired,
        prepTargetMinutes: body.prepTargetMinutes,
        activeStations: body.activeStations,
        deductionTrigger: body.deductionTrigger,
        stockReservePercent: body.stockReservePercent,
        tableCount: body.tableCount,
      },
    });
    return this.done(slug, hand, "settings.trading_changed", branchId, before.trading, body);
  }

  /** The whole week at once: easier to reason about than a row at a time. */
  async saveHours(slug: string, body: WeeklyHours, hand: Hand): Promise<Settings> {
    const branchId = await this.branchId(slug);
    const before = await this.read(slug);
    await this.prisma.$transaction([
      this.prisma.shopHours.deleteMany({ where: { branchId } }),
      this.prisma.shopHours.createMany({
        data: body.rows.map((row) => ({ branchId, weekday: row.weekday, opensAt: toTime(row.opensAt), closesAt: toTime(row.closesAt) })),
      }),
    ]);
    return this.done(slug, hand, "settings.hours_changed", branchId, { rows: before.hours }, body);
  }

  /** The switch above the weekly hours. Null puts the shop back on them. */
  async setOpenNow(slug: string, body: OpenNow, hand: Hand): Promise<Settings> {
    const branchId = await this.branchId(slug);
    const before = await this.read(slug);
    if (body.isOpen === null) {
      await this.prisma.shopOverride.deleteMany({ where: { branchId } });
    } else {
      const until = body.until === null ? null : new Date(body.until);
      await this.prisma.shopOverride.upsert({
        where: { branchId },
        create: { branchId, isOpen: body.isOpen, until },
        update: { isOpen: body.isOpen, until },
      });
    }
    return this.done(slug, hand, "settings.open_switch", branchId, before.openNow ?? {}, body);
  }

  async addClosure(slug: string, body: ClosureWrite, hand: Hand): Promise<Closure> {
    const branchId = await this.branchId(slug);
    const row = await this.prisma.shopClosure.create({
      data: { branchId, startsOn: toDay(body.startsOn), endsOn: toDay(body.endsOn), reason: body.reason },
    });
    await this.note(hand, "settings.closure_added", branchId, undefined, body);
    this.tellTheWebsite();
    return { id: row.id, startsOn: dayOf(row.startsOn), endsOn: dayOf(row.endsOn), reason: row.reason };
  }

  async removeClosure(slug: string, id: string, hand: Hand): Promise<void> {
    const branchId = await this.branchId(slug);
    const { count } = await this.prisma.shopClosure.deleteMany({ where: { id, branchId } });
    if (count === 0) throw new NotFoundException("No such closure");
    await this.note(hand, "settings.closure_removed", branchId, undefined, { id });
    this.tellTheWebsite();
  }

  /** One template per thing that can happen, per way of sending it. */
  async saveTemplate(slug: string, body: TemplateWrite, hand: Hand): Promise<Template> {
    const branchId = await this.branchId(slug);
    const row = await this.prisma.messageTemplate.upsert({
      where: { branchId_event_channel: { branchId, event: body.event, channel: body.channel } },
      create: { branchId, event: body.event, channel: body.channel, body: body.body, isActive: body.isActive },
      update: { body: body.body, isActive: body.isActive },
    });
    await this.note(hand, "settings.template_saved", branchId, undefined, { event: body.event, channel: body.channel });
    return { event: body.event, channel: body.channel, body: row.body, isActive: row.isActive };
  }

  /* --------------------------------------------------------------- shared */

  private async done(
    slug: string,
    hand: Hand,
    action: string,
    branchId: string,
    before: Prisma.InputJsonValue,
    after: Prisma.InputJsonValue,
  ): Promise<Settings> {
    await this.note(hand, action, branchId, before, after);
    this.tellTheWebsite();
    return this.read(slug);
  }

  private async note(hand: Hand, action: string, branchId: string, before: Prisma.InputJsonValue | undefined, after: Prisma.InputJsonValue): Promise<void> {
    await this.audit.record({ actorId: hand.staff.userId, action, entity: "shop_settings", entityId: branchId, before, after, ip: hand.ip });
  }

  /** The website caches whether the shop is open; a change here must reach it. */
  private tellTheWebsite(): void {
    void this.storefront.refresh("shop-status");
    void this.clock.now();
  }
}
