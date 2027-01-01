import { createHash, timingSafeEqual } from "node:crypto";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import {
  assertTransition,
  type DeductionTrigger,
  type CartQuoteResponse,
  type CheckoutOptionsResponse,
  minutesLeft,
  type OrderCreateRequest,
  type OrderCreateResponse,
  orderCreateResponseSchema,
  type OrderReceiptResponse,
  type OrderStatus,
  type PaymentMethod,
  type TrackingResponse,
  type Trigger,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { Prisma } from "../../generated/prisma/client.js";
import { DeliveryService } from "../delivery/delivery.service.js";
import { CashLimitException, PhoneCodeException } from "../payments/payment.problems.js";
import { PaymentsService } from "../payments/payments.service.js";
import { PhoneCodesService } from "../payments/phone-codes.service.js";
import { RecipeReader } from "../inventory/recipe-reader.service.js";
import { SNAPSHOT_COLUMNS, type SnapshotSource, snapshotOf } from "../settings/snapshot.js";
import { CouponsService } from "../coupons/coupons.service.js";
import { ReorderTokens } from "../customer/reorder-token.js";
import { uuidv7 } from "../customer/uuidv7.js";
import { GiftCardsService } from "../gift-cards/gift-cards.service.js";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { ReferralsService } from "../referrals/referrals.service.js";
import { SlotsService } from "../slots/slots.service.js";
import { SubscriptionsService } from "../subscriptions/subscriptions.service.js";
import { PricingService } from "../pricing/pricing.service.js";
import { Clock } from "../shop/clock.js";
import { ShopService } from "../shop/shop.service.js";
import { orderCode } from "./order-code.js";
import { TrackingTokens } from "../realtime/tracking-token.js";
import { OrderEvents } from "./order.events.js";
import { CouponGoneException, OrderMovedException, PaymentMethodException, ReusedKeyException, ShopClosedException, TotalChangedException } from "./order.problems.js";

const KEY_LIFETIME = 24 * 60 * 60 * 1_000;

/** Kept for a repeat. The payment step is worked out again each time, so its password is never stored. */
const storedSchema = orderCreateResponseSchema.omit({ payment: true });
type Stored = Omit<OrderCreateResponse, "payment">;

export interface MoveOptions {
  /** The staff member who did it. Left out when the server moved it by itself. */
  actorId?: string | null;
  /** The version the caller had on screen. Left out by the server's own jobs. */
  expectedVersion?: number;
  /** Why, for an override, a cancellation or a refund. Kept on the history row. */
  reason?: string;
  /** Skip the usual order of statuses. Only an override does this. */
  force?: boolean;
}

interface Ticket {
  key: string;
  requestHash: string;
}

/** Everything the receipt and the tracking page need, in one read. */
const FULL_ORDER = {
  items: { orderBy: { id: "asc" }, include: { addOns: { orderBy: { id: "asc" } } } },
  history: { orderBy: [{ at: "asc" }, { id: "asc" }] },
  customer: { select: { phoneE164: true } },
  branch: { select: { settings: { select: { prepTargetMinutes: true } } } },
} satisfies Prisma.OrderInclude;

type FullOrder = Prisma.OrderGetPayload<{ include: typeof FULL_ORDER }>;

const isDuplicate = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly shop: ShopService,
    private readonly pricing: PricingService,
    private readonly recipes: RecipeReader,
    private readonly delivery: DeliveryService,
    private readonly payments: PaymentsService,
    private readonly codes: PhoneCodesService,
    private readonly events: OrderEvents,
    private readonly tokens: TrackingTokens,
    private readonly coupons: CouponsService,
    private readonly reorderTokens: ReorderTokens,
    private readonly loyalty: LoyaltyService,
    private readonly slots: SlotsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly giftCards: GiftCardsService,
    private readonly referrals: ReferralsService,
  ) {}

  async options(slug: string): Promise<CheckoutOptionsResponse> {
    const { lat, lng, settings } = await this.branch(slug);
    return {
      paymentMethods: this.methods(settings.paymentMethods),
      cash: { capPaisa: Number(settings.codCapPaisa), codeRequired: settings.codOtpRequired },
      delivery:
        lat === null || lng === null
          ? null
          : { center: { lat: Number(lat), lng: Number(lng) }, maxRadiusKm: Number(settings.maxRadiusKm) },
      tableCount: settings.tableCount,
    };
  }

  /**
   * Makes one order per key, however often the request arrives. The key is saved
   * in the same transaction as the order, so there is never one without the other:
   * a second request at the same moment waits on the key, then gets the first answer.
   */
  async create(slug: string, key: string, request: OrderCreateRequest): Promise<OrderCreateResponse> {
    const ticket = { key, requestHash: createHash("sha256").update(JSON.stringify([slug, request])).digest("hex") };
    // Before any other check: a retry must find its order even if the shop has closed since.
    const earlier = await this.answered(ticket);
    if (earlier) return earlier;

    const branch = await this.branch(slug);
    const status = await this.shop.status(slug);
    if (!status.isOpen) throw new ShopClosedException(status.nextOpenAt);
    if (!this.methods(branch.settings.paymentMethods).includes(request.paymentMethod)) throw new PaymentMethodException();

    const { fulfilment } = request;
    const quote = await this.pricing.quote(slug, {
      lines: request.lines,
      fulfilment,
      ...(request.couponCode === undefined ? {} : { couponCode: request.couponCode }),
      phone: request.contact.phone,
      ...(request.redeemLoyalty === true ? { redeemLoyalty: true } : {}),
      ...(request.spendCup === true ? { spendCup: true } : {}),
      ...(request.giftCard ? { giftCard: request.giftCard } : {}),
    });
    if (quote.totalPaisa !== request.reviewedTotalPaisa) throw new TotalChangedException(quote);

    // The chosen slot must still be inside opening hours and have a place left
    //. "soon" skips both checks.
    if (request.scheduledFor) {
      await this.slots.assertAvailable(slug, new Date(request.scheduledFor));
    }
    const distanceKm = fulfilment.type === "DELIVERY" ? (await this.delivery.quote(slug, fulfilment)).distanceKm : null;

    let saved: Stored;
    try {
      const codeId = request.paymentMethod === "COD" ? await this.checkCash(branch.settings, request, quote.totalPaisa) : null;
      saved = await this.save(branch.id, branch.settings, ticket, request, quote, distanceKm, codeId);
    } catch (error) {
      // Somebody else took the last use of the code between the cart and the
      // button. The order is not refused: it is re-priced without the code and
      // the customer is asked to confirm the new total, the same way they
      // would be if a drink's price had changed under them.
      if (error instanceof CouponGoneException) {
        throw new TotalChangedException(await this.pricing.quote(slug, { lines: request.lines, fulfilment }));
      }
      // The same request got there first: it has the key, and has used up the phone code.
      const winner = isDuplicate(error) || error instanceof PhoneCodeException ? await this.answered(ticket) : null;
      if (!winner) throw error;
      return winner;
    }
    await this.forgetOldKeys();
    return this.answer(saved);
  }

  /** The limit, and the phone code when the shop asks for one. Returns the code to use up with the order. */
  private async checkCash(
    { codCapPaisa, codOtpRequired }: { codCapPaisa: bigint; codOtpRequired: boolean },
    { contact, phoneCode }: OrderCreateRequest,
    totalPaisa: number,
  ): Promise<string | null> {
    if (totalPaisa > codCapPaisa) throw new CashLimitException(Number(codCapPaisa));
    return codOtpRequired ? this.codes.check(contact.phone, phoneCode) : null;
  }

  /**
   * Finds the order, or refuses in exactly the same way whether the code is unknown or
   * the phone number is wrong — same sentence, and the same work either way, so nobody
   * can tell one from the other by what comes back or by how long it took.
   */
  /** Lookup by order code only. Used for the public track view: callers may only
   * hand out what fits the receipt schema (items + status + totals — no address
   * or contact), so leaking the row itself is safe. */
  private async forCode(code: string) {
    const order = await this.prisma.order.findUnique({ where: { code }, include: FULL_ORDER });
    if (!order) throw new NotFoundException("No order with that number");
    return order;
  }

  private async forPhone(code: string, phone: string) {
    const order = await this.prisma.order.findUnique({
      where: { code },
      include: FULL_ORDER,
    });
    // An unknown code is compared against a number that matches nothing, so the same
    // digesting and the same comparison happen on both paths.
    const digest = (value: string) => createHash("sha256").update(value).digest();
    const stored = digest(order?.customer.phoneE164 ?? "\u0000");
    if (!timingSafeEqual(stored, digest(phone)) || !order) {
      throw new NotFoundException("We could not find that order with that phone number");
    }
    return order;
  }

  /** The same answer for an unknown code and a wrong phone, so codes cannot be probed. */
  async receipt(code: string, phone: string): Promise<OrderReceiptResponse> {
    return this.describe(await this.forPhone(code, phone));
  }

  /**
   * The receipt, where the order has got to, and a short-lived pass for the live
   * updates. Phone is optional: with the right phone the rider contact shows,
   * without it the view is limited to items + status by the receipt schema.
   */
  async track(code: string, phone: string | null): Promise<TrackingResponse> {
    const order = phone === null ? await this.forCode(code) : await this.forPhone(code, phone);
    const { token, expiresAt } = this.tokens.issue(order.code);
    const etaMinutes = minutesLeft({
      status: order.status,
      type: order.type,
      placedAt: order.placedAt,
      prepTargetMinutes: order.branch.settings?.prepTargetMinutes ?? 0,
      now: this.clock.now(),
    });
    // While the order is on the way, the latest rider ping goes on the
    // tracking payload. The page polls the same endpoint every few seconds, so
    // nothing more is needed to make the map move.
    const riderLocation = order.status === "OUT_FOR_DELIVERY" && order.riderId
      ? await this.prisma.riderLocation.findFirst({
          where: { orderId: order.id },
          select: { lat: true, lng: true, updatedAt: true },
        })
      : null;
    return {
      ...(await this.describe(order)),
      timeline: order.history.map((row) => ({ status: row.to, at: row.at.toISOString() })),
      ...(etaMinutes === undefined ? {} : { etaMinutes }),
      trackingToken: token,
      tokenExpiresAt: expiresAt.toISOString(),
      ...(riderLocation
        ? { riderLocation: { lat: Number(riderLocation.lat), lng: Number(riderLocation.lng), updatedAt: riderLocation.updatedAt.toISOString() } }
        : {}),
    };
  }

  /**
   * The one place a status change is written: the row in the order's history, the
   * order itself, and the announcement the live connection listens for. Staff routes
   * and the kitchen screen go through here.
   */
  /**
   * The one place a status is written. `expectedVersion` is the version the
   * caller was looking at: give it, and an order somebody else has touched
   * since is refused rather than overwritten. `force` is for a manager
   * overriding the usual order of things, and always carries a reason.
   */
  async move(code: string, to: OrderStatus, by: Trigger, options: MoveOptions = {}): Promise<OrderStatus> {
    const { actorId, expectedVersion, reason, force = false } = options;
    const now = this.clock.now();
    const order = await this.prisma.order.findUnique({ where: { code }, select: { id: true, branchId: true, status: true, type: true, version: true, customerId: true } });
    if (!order) throw new NotFoundException("No order has that code");
    // Checked before the write as well as inside it, so a stale screen is told
    // plainly rather than losing a race it never knew it was in.
    if (expectedVersion !== undefined && expectedVersion !== order.version) throw new OrderMovedException();
    if (!force) assertTransition(order.status, to, by, order.type);

    await this.prisma.$transaction(async (db) => {
      const changed = await db.order.updateMany({
        where: { id: order.id, version: order.version },
        data: { status: to, version: { increment: 1 }, ...(to === "PLACED" ? { placedAt: now } : {}) },
      });
      // Somebody else moved it while we were deciding. Theirs stands; ours is dropped.
      if (changed.count === 0) throw new OrderMovedException();
      await db.orderStatusHistory.create({ data: { orderId: order.id, from: order.status, to, at: now, actorId: actorId ?? null, reason: reason ?? null } });
      // A cancelled order gives its discount code back, in the same
      // transaction that cancels it. Cancelling twice gives nothing back
      // twice: the second finds no redemption row and stops.
      if (to === "CANCELLED") await this.coupons.release(db, order.id);
    });
    this.events.emit("order.moved", { branchId: order.branchId, orderId: order.id, code, from: order.status, to, at: now });
    // Loyalty follows the status: earning on completion, reversing on cancel
    // or refund. Called after the transaction so a slow retry on the
    // ledger cannot hold the order's move.
    if (to === "DELIVERED" || to === "PICKED_UP") {
      await this.loyalty.earn(order.id);
      // Referral reward on the FRIEND's first delivered order. The
      // service itself refuses to pay twice (marks the customer rewarded
      // before issuing the gift cards).
      const customerId = order.customerId;
      if (to === "DELIVERED" && customerId) {
        await this.prisma.$transaction((db) =>
          this.referrals.rewardIfFirstDelivery(db, {
            orderId: order.id,
            customerId,
            branchId: order.branchId,
          }),
        );
      }
    } else if (to === "CANCELLED" || to === "REFUNDED") {
      await this.loyalty.reverseFor(order.id);
    }
    return to;
  }

  private async describe(order: FullOrder): Promise<OrderReceiptResponse> {
    // Only while the order is still waiting: once it is placed, a past refusal is just noise.
    const decline = order.paymentStatus === "FAILED" ? await this.payments.lastDecline(order.id) : undefined;
    return {
      code: order.code,
      type: order.type,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      ...(decline ? { declineMessage: decline } : {}),
      createdAt: order.createdAt.toISOString(),
      items: order.items.map((item) => ({
        name: item.nameSnapshot,
        options: item.addOns.map((addOn) => addOn.nameSnapshot),
        ...(item.note ? { note: item.note } : {}),
        qty: item.qty,
        lineTotalPaisa: Number(item.lineTotalPaisa),
      })),
      subtotalPaisa: Number(order.subtotalPaisa),
      discountPaisa: Number(order.discountPaisa),
      deliveryFeePaisa: Number(order.deliveryFeePaisa),
      taxPaisa: Number(order.taxPaisa),
      totalPaisa: Number(order.totalPaisa),
    };
  }

  private methods(switchedOn: readonly PaymentMethod[]): PaymentMethod[] {
    return switchedOn.filter((method) => this.payments.supports(method));
  }

  private async branch(slug: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { slug },
      select: {
        id: true,
        lat: true,
        lng: true,
        settings: { select: { paymentMethods: true, maxRadiusKm: true, deductionTrigger: true, tableCount: true, ...SNAPSHOT_COLUMNS } },
      },
    });
    if (!branch?.settings) throw new NotFoundException("No such branch");
    return { ...branch, settings: branch.settings };
  }

  private async answered({ key, requestHash }: Ticket): Promise<OrderCreateResponse | null> {
    const held = await this.prisma.idempotencyKey.findUnique({ where: { key } });
    if (!held || held.expiresAt <= this.clock.now()) return null;
    if (held.requestHash !== requestHash) throw new ReusedKeyException();
    return this.answer(storedSchema.parse(held.responseJson));
  }

  private async answer(stored: Stored): Promise<OrderCreateResponse> {
    return { ...stored, payment: await this.payments.next(stored.code) };
  }

  private async save(
    branchId: string,
    settings: SnapshotSource & { deductionTrigger: DeductionTrigger },
    { key, requestHash }: Ticket,
    { contact, fulfilment, paymentMethod, scheduledFor, redeemLoyalty, spendCup, giftCard }: OrderCreateRequest,
    quote: CartQuoteResponse,
    distanceKm: number | null,
    codeId: string | null,
  ): Promise<Stored> {
    const now = this.clock.now();
    const status = paymentMethod === "COD" ? "PLACED" : "PENDING_PAYMENT";
    const paymentStatus = paymentMethod === "COD" ? "COD_PENDING" : "UNPAID";
    const { totalPaisa } = quote;

    const [next] = await this.prisma.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('order_code_seq')`;
    if (!next) throw new Error("order_code_seq gave no number");
    const code = orderCode(Number(next.nextval));

    // The reorder link in the WhatsApp receipt. The id is picked
    // here so the token can be signed before the row exists; Prisma writes
    // the same id a line below, and the token reads it back when the
    // customer taps the link up to thirty days later.
    const orderId = uuidv7(now.getTime());
    const { token: reorderToken } = this.reorderTokens.issue(orderId, now);

    const response: Stored = { code, status, paymentStatus, totalPaisa, reorderToken };

    const optionIds = quote.lines.flatMap((line) => line.options.map((option) => option.id));
    const options = await this.prisma.addOnOption.findMany({ where: { id: { in: optionIds } }, select: { id: true, groupId: true } });
    const groupOf = new Map(options.map((option) => [option.id, option.groupId]));

    // What each line takes out of the store room, worked out now and written onto
    // the order. A recipe edited next week cannot change what this order used,
    // what it cost to make, or what it earned.
    const needs = await this.recipes.expand(
      branchId,
      quote.lines.map((line) => ({ productId: line.productId, qty: line.qty, optionIds: line.options.map((option) => option.id) })),
    );

    // The code the quote accepted, if any. What it takes off is already in the
    // totals above; the use itself is claimed inside the transaction below.
    const used = quote.coupon?.ok === true ? quote.coupon : null;
    const coupon = used === null ? null : await this.coupons.find(branchId, used.code);

    const order = await this.prisma.$transaction(async (db) => {
      // First, so that a request with the same key stops here until this one is done.
      await db.idempotencyKey.deleteMany({ where: { key, expiresAt: { lte: now } } });
      await db.idempotencyKey.create({
        data: { key, requestHash, responseJson: response, statusCode: 201, expiresAt: new Date(now.getTime() + KEY_LIFETIME) },
      });
      if (codeId) await this.codes.consume(db, codeId);

      const customer = await db.customer.upsert({
        where: { branchId_phoneE164: { branchId, phoneE164: contact.phone } },
        create: { branchId, phoneE164: contact.phone, name: contact.name },
        update: { name: contact.name },
      });
      const order = await db.order.create({
        data: {
          id: orderId,
          ...{ branchId, customerId: customer.id, code, type: fulfilment.type, status, paymentStatus, paymentMethod },
          subtotalPaisa: quote.subtotalPaisa,
          discountPaisa: quote.discountPaisa,
          couponCode: used?.code ?? null,
          deliveryFeePaisa: quote.deliveryFeePaisa,
          taxPaisa: quote.taxPaisa,
          totalPaisa,
          distanceKm,
          ...(fulfilment.type === "DELIVERY"
            ? { address: { text: fulfilment.address }, lat: fulfilment.lat, lng: fulfilment.lng }
            : {}),
          ...(fulfilment.type === "DINE_IN" ? { tableNumber: fulfilment.tableNumber } : {}),
          deductionTrigger: settings.deductionTrigger,
          // The rules this order was placed under, so its receipt always adds up.
          settingsSnapshot: snapshotOf(settings),
          placedAt: status === "PLACED" ? now : null,
          createdAt: now,
          scheduledFor: scheduledFor ? new Date(scheduledFor) : null,
          loyaltyApplied: redeemLoyalty === true && (quote.loyaltyDiscountPaisa ?? 0) > 0,
          items: {
            create: quote.lines.map((line, index) => ({
              productId: line.productId,
              nameSnapshot: line.name,
              unitPricePaisa: line.unitPricePaisa,
              qty: line.qty,
              lineTotalPaisa: line.lineTotalPaisa,
              note: line.note ?? null,
              optionsSnapshot: line.options.map((option) => ({ ...option, groupId: groupOf.get(option.id) ?? null })),
              // Plain data; the cast only tells Prisma this object is JSON.
              materialsSnapshot: (needs[index] ?? []) as unknown as Prisma.InputJsonValue,
              addOns: { create: line.options.map(({ id, name, pricePaisa }) => ({ optionId: id, nameSnapshot: name, pricePaisa })) },
            })),
          },
          history: { create: { to: status, at: now } },
        },
      });
      // The claim lives in the same transaction as the order, so a use is
      // never taken for an order that did not happen, and never lost for one
      // that did. One statement, and it only succeeds while uses are left.
      if (coupon !== null && used !== null) {
        const taken = await this.coupons.claim(
          db,
          { couponId: coupon.id, orderId: order.id, phoneE164: contact.phone, discountPaisa: quote.discountPaisa },
          coupon.totalCap,
        );
        if (!taken) throw new CouponGoneException();
      }

      // One cup off an active CUPS subscription. The quote has
      // already priced it; spending is here so the deduction and the order
      // live in the same transaction.
      if (spendCup === true && (quote.subscriptionCupDiscountPaisa ?? 0) > 0) {
        const sub = await this.subscriptions.activeCupsSubscription(customer.id);
        if (sub) await this.subscriptions.spendCup(db, sub.id);
      }

      // A gift card. The PIN was checked at quote time; the balance
      // comes down here with the order attached.
      if (giftCard && (quote.giftCardAppliedPaisa ?? 0) > 0) {
        await this.giftCards.spend(db, {
          branchId,
          code: giftCard.code,
          pin: giftCard.pin,
          orderId: order.id,
          amountPaisa: quote.giftCardAppliedPaisa ?? 0,
        });
      }

      // If the customer spent stamps on this order, write the −stampsPerReward
      // ledger row in the same transaction. The branch's setting, read above,
      // decides how many stamps a reward costs.
      if (order.loyaltyApplied) {
        const branchSettings = await db.shopSettings.findUnique({
          where: { branchId },
          select: { stampsPerReward: true },
        });
        if (branchSettings) {
          await this.loyalty.redeem(db, {
            customerId: customer.id,
            branchId,
            orderId: order.id,
            stamps: branchSettings.stampsPerReward,
          });
        }
      }

      await this.payments.open(db, order);
      return order;
    });
    this.events.emit("order.moved", { branchId, orderId: order.id, code, from: null, to: status, at: now });
    if (status === "PLACED") this.events.emit("order.placed", { branchId, orderId: order.id, code });
    return response;
  }

    /** Housekeeping. The order is already made, so a failure here must not reach the customer. */
  private async forgetOldKeys(): Promise<void> {
    try {
      await this.prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lte: this.clock.now() } } });
    } catch (error) {
      this.logger.warn(`Old idempotency keys were not removed: ${(error as Error).name}`);
    }
  }
}
