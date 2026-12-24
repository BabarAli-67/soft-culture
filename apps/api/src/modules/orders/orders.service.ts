import { createHash, timingSafeEqual } from "node:crypto";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import {
  assertTransition,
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
import { PricingService } from "../pricing/pricing.service.js";
import { Clock } from "../shop/clock.js";
import { ShopService } from "../shop/shop.service.js";
import { orderCode } from "./order-code.js";
import { TrackingTokens } from "../realtime/tracking-token.js";
import { OrderEvents } from "./order.events.js";
import { OrderMovedException, PaymentMethodException, ReusedKeyException, ShopClosedException, TotalChangedException } from "./order.problems.js";

const KEY_LIFETIME = 24 * 60 * 60 * 1_000;

/** Kept for a repeat. The payment step is worked out again each time, so its password is never stored. */
const storedSchema = orderCreateResponseSchema.omit({ payment: true });
type Stored = Omit<OrderCreateResponse, "payment">;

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
    private readonly delivery: DeliveryService,
    private readonly payments: PaymentsService,
    private readonly codes: PhoneCodesService,
    private readonly events: OrderEvents,
    private readonly tokens: TrackingTokens,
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
    const quote = await this.pricing.quote(slug, { lines: request.lines, fulfilment });
    if (quote.totalPaisa !== request.reviewedTotalPaisa) throw new TotalChangedException(quote);
    const distanceKm = fulfilment.type === "DELIVERY" ? (await this.delivery.quote(slug, fulfilment)).distanceKm : null;

    let saved: Stored;
    try {
      const codeId = request.paymentMethod === "COD" ? await this.checkCash(branch.settings, request, quote.totalPaisa) : null;
      saved = await this.save(branch.id, ticket, request, quote, distanceKm, codeId);
    } catch (error) {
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

  /** The receipt, where the order has got to, and a short-lived pass for the live updates. */
  async track(code: string, phone: string): Promise<TrackingResponse> {
    const order = await this.forPhone(code, phone);
    const { token, expiresAt } = this.tokens.issue(order.code);
    const etaMinutes = minutesLeft({
      status: order.status,
      type: order.type,
      placedAt: order.placedAt,
      prepTargetMinutes: order.branch.settings?.prepTargetMinutes ?? 0,
      now: this.clock.now(),
    });
    return {
      ...(await this.describe(order)),
      timeline: order.history.map((row) => ({ status: row.to, at: row.at.toISOString() })),
      ...(etaMinutes === undefined ? {} : { etaMinutes }),
      trackingToken: token,
      tokenExpiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * The one place a status change is written: the row in the order's history, the
   * order itself, and the announcement the live connection listens for. Staff routes
   * (SC-4.3) and the kitchen screen (SC-4.4) go through here.
   */
  async move(code: string, to: OrderStatus, by: Trigger, actorId?: string): Promise<OrderStatus> {
    const now = this.clock.now();
    const order = await this.prisma.order.findUnique({ where: { code }, select: { id: true, branchId: true, status: true, type: true, version: true } });
    if (!order) throw new NotFoundException("No order has that code");
    assertTransition(order.status, to, by, order.type);

    await this.prisma.$transaction(async (db) => {
      const changed = await db.order.updateMany({
        where: { id: order.id, version: order.version },
        data: { status: to, version: { increment: 1 }, ...(to === "PLACED" ? { placedAt: now } : {}) },
      });
      // Somebody else moved it while we were deciding. Theirs stands; ours is dropped.
      if (changed.count === 0) throw new OrderMovedException();
      await db.orderStatusHistory.create({ data: { orderId: order.id, from: order.status, to, at: now, actorId: actorId ?? null } });
    });
    this.events.emit("order.moved", { branchId: order.branchId, orderId: order.id, code, from: order.status, to, at: now });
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
      select: { id: true, lat: true, lng: true, settings: { select: { paymentMethods: true, maxRadiusKm: true, codCapPaisa: true, codOtpRequired: true } } },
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
    { key, requestHash }: Ticket,
    { contact, fulfilment, paymentMethod }: OrderCreateRequest,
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
    const response: Stored = { code, status, paymentStatus, totalPaisa };

    const optionIds = quote.lines.flatMap((line) => line.options.map((option) => option.id));
    const options = await this.prisma.addOnOption.findMany({ where: { id: { in: optionIds } }, select: { id: true, groupId: true } });
    const groupOf = new Map(options.map((option) => [option.id, option.groupId]));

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
          ...{ branchId, customerId: customer.id, code, type: fulfilment.type, status, paymentStatus, paymentMethod },
          subtotalPaisa: quote.subtotalPaisa,
          discountPaisa: quote.discountPaisa,
          deliveryFeePaisa: quote.deliveryFeePaisa,
          taxPaisa: quote.taxPaisa,
          totalPaisa,
          distanceKm,
          ...(fulfilment.type === "DELIVERY"
            ? { address: { text: fulfilment.address }, lat: fulfilment.lat, lng: fulfilment.lng }
            : {}),
          placedAt: status === "PLACED" ? now : null,
          createdAt: now,
          items: {
            create: quote.lines.map((line) => ({
              productId: line.productId,
              nameSnapshot: line.name,
              unitPricePaisa: line.unitPricePaisa,
              qty: line.qty,
              lineTotalPaisa: line.lineTotalPaisa,
              note: line.note ?? null,
              optionsSnapshot: line.options.map((option) => ({ ...option, groupId: groupOf.get(option.id) ?? null })),
              addOns: { create: line.options.map(({ id, name, pricePaisa }) => ({ optionId: id, nameSnapshot: name, pricePaisa })) },
            })),
          },
          history: { create: { to: status, at: now } },
        },
      });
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
