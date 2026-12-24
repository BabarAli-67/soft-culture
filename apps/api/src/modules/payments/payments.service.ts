import { Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { assertPaymentTransition, assertTransition, type OnlinePaymentMethod, type PaymentMethod, type PaymentStep } from "@sc/shared";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../database/prisma.service.js";
import type { Order, Payment, Prisma } from "../../generated/prisma/client.js";
import { OrderEvents } from "../orders/order.events.js";
import { Clock } from "../shop/clock.js";
import { Alerts } from "./alerts.js";
import { PaymentMethodException } from "../orders/order.problems.js";
import { NotPayableException, ProviderDownException } from "./payment.problems.js";
import { BadSignatureError, PAYMENT_PROVIDERS, type PaymentMessage, type PaymentProvider, ProviderDownError, type ProviderRequest } from "./payment-provider.js";
import { declineMessage } from "./providers/decline.js";
import { decide, type Decision } from "./settle.js";

/** A second press this soon after the first gets the same attempt, not another one. */
const DOUBLE_CLICK = 10_000;

type Db = Prisma.TransactionClient;
type NewOrder = Pick<Order, "id" | "paymentMethod" | "totalPaisa">;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly events: OrderEvents,
    private readonly alerts: Alerts,
    @Inject(PAYMENT_PROVIDERS) private readonly providers: readonly PaymentProvider[],
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Whether this method can be used at all, whatever the settings say. */
  supports(method: PaymentMethod): boolean {
    return method === "COD" || this.provider(method) !== undefined;
  }

  /** The provider for this method, if there is one and its keys are set. */
  provider(method: PaymentMethod): PaymentProvider | undefined {
    return this.providers.find((provider) => provider.method === method && provider.ready);
  }

  /**
   * Records a try at paying, in the same transaction as the order. No payment company is
   * called from in here: a transaction must never wait on somebody else's server.
   */
  open(db: Db, { id: orderId, paymentMethod, totalPaisa }: NewOrder): Promise<Payment> {
    const now = this.clock.now();
    const cash = paymentMethod === "COD";
    return db.payment.create({
      data: {
        ...{ orderId, provider: paymentMethod, amountPaisa: totalPaisa, createdAt: now },
        status: cash ? "COD_PENDING" : "UNPAID",
        reference: cash ? null : this.require(paymentMethod).newReference(now),
      },
    });
  }

  /** What the customer does next for this order. Repeating the question gives the same answer. */
  async next(code: string): Promise<PaymentStep> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { code },
      include: { payments: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 } },
    });
    const [latest] = order.payments;
    // Paid or cancelled since: the order page has the rest of the story.
    if (order.status !== "PENDING_PAYMENT" || latest?.status !== "UNPAID") return { next: "NONE" };
    try {
      return await this.step(order, latest);
    } catch (error) {
      // The order is saved. Rather than lose it, send the customer to its own page,
      // where they can try the payment again in a moment.
      if (!(error instanceof ProviderDownError)) throw error;
      this.logger.warn(`${order.paymentMethod} could not start a payment: ${error.message}`);
      return { next: "LATER" };
    }
  }

  /** One plain sentence about the last payment that did not work, for the customer. */
  async lastDecline(orderId: string): Promise<string | undefined> {
    const failed = await this.prisma.payment.findFirst({
      where: { orderId, status: { in: ["FAILED", "FLAGGED"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (!failed || failed.status === "FLAGGED") return undefined;
    return declineMessage((failed.declineReason ?? null) as Parameters<typeof declineMessage>[0]);
  }

  /** Another try, for a customer whose payment failed or who came back without paying. */
  async retry(code: string, phone: string, method?: OnlinePaymentMethod): Promise<PaymentStep> {
    const found = await this.prisma.order.findFirst({
      where: { code, customer: { phoneE164: phone } },
      select: { id: true, branch: { select: { settings: { select: { paymentMethods: true } } } } },
    });
    if (!found) throw new NotFoundException("We could not find that order with that phone number");
    if (method && !(found.branch.settings?.paymentMethods ?? []).includes(method)) throw new PaymentMethodException();

    const { order, attempt } = await this.prisma.$transaction(async (db) => {
      const locked = await this.lock(db, found.id);
      const now = this.clock.now();
      const payable = locked.status === "PENDING_PAYMENT" && locked.paymentStatus !== "FLAGGED" && now < this.deadline(locked);
      const order = method && method !== locked.paymentMethod ? { ...locked, paymentMethod: method } : locked;
      if (!payable || !this.provider(order.paymentMethod)) throw new NotPayableException();

      const latest = await db.payment.findFirst({ where: { orderId: order.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      const again = latest?.status === "UNPAID" && latest.provider === order.paymentMethod && now.getTime() - latest.createdAt.getTime() < DOUBLE_CLICK;
      if (again && latest) return { order, attempt: latest };

      const attempt = await this.open(db, order);
      const paymentStatus = order.paymentStatus === "UNPAID" ? {} : { paymentStatus: "UNPAID" as const };
      if (paymentStatus.paymentStatus) assertPaymentTransition(order.paymentStatus, "UNPAID");
      await db.order.update({ where: { id: order.id }, data: { ...paymentStatus, paymentMethod: order.paymentMethod, version: { increment: 1 } } });
      return { order, attempt };
    });

    try {
      return await this.step(order, attempt);
    } catch (error) {
      // The order keeps its place in the queue, and the customer is told plainly.
      if (!(error instanceof ProviderDownError)) throw error;
      this.logger.warn(`${order.paymentMethod} could not start a payment: ${error.message}`);
      throw new ProviderDownException();
    }
  }

  /**
   * A customer's browser coming back from the payment company. Nothing in the request is
   * believed. If it carries a signed message, that message counts; otherwise the provider
   * is asked directly. Either way it ends with the order to show them, or nothing.
   */
  async returned(provider: PaymentProvider, request: ProviderRequest, ip: string | undefined): Promise<string | null> {
    const signed = await this.receive(provider, request, ip).catch((error: unknown) => {
      if (error instanceof BadSignatureError) return undefined;
      throw error;
    });
    if (signed !== undefined) return signed;

    const reference = provider.referenceIn(request);
    const payment = reference === null ? null : await this.find(provider, { reference, providerTxnId: reference });
    if (!payment) return null;
    if (!provider.confirm) return payment.code;

    // They are standing in front of the till: ask the company itself rather than wait.
    try {
      const message = await provider.confirm(payment);
      if (message) await this.apply(provider, { ...message, reference: payment.reference ?? "" });
    } catch (error) {
      if (!(error instanceof ProviderDownError)) throw error;
      this.logger.warn(`${provider.method} could not be asked about a payment: ${error.message}`);
    }
    return payment.code;
  }

  /** By our own name for the try, or by theirs. A reference cannot be guessed. */
  private async find(provider: PaymentProvider, { reference, providerTxnId }: { reference: string; providerTxnId: string | null }) {
    const names = [...(reference ? [{ reference }] : []), ...(providerTxnId ? [{ providerTxnId }] : [])];
    if (names.length === 0) return null;
    const payment = await this.prisma.payment.findFirst({
      where: { provider: provider.method, OR: names },
      select: { id: true, orderId: true, reference: true, providerTxnId: true, order: { select: { code: true } } },
    });
    return payment && { ...payment, code: payment.order.code };
  }

  /**
   * Takes a message from a provider, whichever way it came. Only its signature makes it
   * believable. Safe to repeat: the order row is locked, and a settled payment stays settled.
   * Returns the order's code, so that a customer who brought the message can be shown it.
   */
  async receive(provider: PaymentProvider, request: ProviderRequest, ip: string | undefined): Promise<string | null> {
    let message: PaymentMessage;
    try {
      message = provider.read(request);
    } catch (error) {
      if (!(error instanceof BadSignatureError)) throw error;
      this.alerts.suspicious("PAYMENT_BAD_SIGNATURE", { provider: provider.method, reason: error.message, ip: ip ?? null });
      throw error;
    }

    return this.apply(provider, message);
  }

  /** Puts a message that is already proved real against its payment. */
  private async apply(provider: PaymentProvider, message: PaymentMessage): Promise<string | null> {
    const payment = await this.find(provider, message);
    if (!payment) {
      this.alerts.raise("PAYMENT_UNKNOWN_REFERENCE", { provider: provider.method, outcome: message.outcome });
      return null;
    }

    const { order, decision, movedAt } = await this.prisma.$transaction((db) => this.settle(db, payment, message));
    this.logger.log({ msg: "Payment message", provider: provider.method, order: order.code, outcome: message.outcome, decision: decision.do });
    if (decision.do === "FLAG" || decision.do === "ASK") {
      this.alerts.raise(`PAYMENT_${decision.reason}`, { provider: provider.method, order: order.code, payment: payment.id });
    }
    if (decision.do === "PAY" && movedAt) {
      const moved = { branchId: order.branchId, orderId: order.id, code: order.code };
      this.events.emit("order.moved", { ...moved, from: order.status, to: "PLACED", at: movedAt });
      this.events.emit("order.placed", moved);
    }
    return order.code;
  }

  private async settle(
    db: Db,
    { id, orderId }: { id: string; orderId: string },
    message: PaymentMessage,
  ): Promise<{ order: Order; decision: Decision; movedAt?: Date }> {
    const order = await this.lock(db, orderId);
    // Read again: another copy of this message may have finished while we waited for the lock.
    const payment = await db.payment.findUniqueOrThrow({ where: { id } });
    const { providerTxnId } = message;
    const used = providerTxnId ? await db.payment.count({ where: { provider: payment.provider, providerTxnId, id: { not: id } } }) : 0;
    const decision = decide(message, {
      payment: { status: payment.status, amountPaisa: Number(payment.amountPaisa) },
      order,
      transactionUsed: used > 0,
    });
    if (decision.do === "NOTHING" || decision.do === "ASK") return { order, decision };

    const now = this.clock.now();
    const status = decision.do === "PAY" ? "PAID" : decision.do === "FAIL" ? "FAILED" : "FLAGGED";
    assertPaymentTransition(payment.status, status);
    await db.payment.update({
      where: { id },
      data: {
        ...{ status, raw: message.raw, verifiedAt: now },
        ...(decision.do === "FAIL" ? { declineReason: message.decline ?? "UNKNOWN" } : {}),
        // A failed try may still succeed later under its real id, and a reused id belongs to another payment.
        ...(status !== "FAILED" && used === 0 ? { providerTxnId } : {}),
        ...(decision.do === "FLAG" ? { flagReason: decision.reason } : {}),
      },
    });

    if (decision.do === "PAY") {
      assertTransition(order.status, "PLACED", "system", order.type);
      assertPaymentTransition(order.paymentStatus, "PAID");
      await db.order.update({ where: { id: orderId }, data: { status: "PLACED", paymentStatus: "PAID", placedAt: now, version: { increment: 1 } } });
      await db.orderStatusHistory.create({ data: { orderId, from: order.status, to: "PLACED", at: now, reason: "Payment verified" } });
      return { order, decision, movedAt: now };
    }

    // A late failure of an old try says nothing about a newer one that is still going on.
    // An older one that was left open does not count: the customer has moved on from it.
    const newer = { orderId, status: "UNPAID", createdAt: { gt: payment.createdAt } } as const;
    const open = decision.do === "FAIL" ? await db.payment.count({ where: newer }) : 0;
    const waiting = order.paymentStatus === "UNPAID" || order.paymentStatus === "FAILED";
    if (waiting && open === 0 && order.paymentStatus !== status) {
      assertPaymentTransition(order.paymentStatus, status);
      await db.order.update({ where: { id: orderId }, data: { paymentStatus: status, version: { increment: 1 } } });
    }
    return { order, decision };
  }

  /** Payments and the cancel job change an order one at a time. */
  private async lock(db: Db, orderId: string): Promise<Order> {
    await db.$queryRaw`SELECT 1 AS locked FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    return db.order.findUniqueOrThrow({ where: { id: orderId } });
  }

  private deadline(order: Order): Date {
    return new Date(order.createdAt.getTime() + this.env.PAYMENT_TIMEOUT_MINUTES * 60_000);
  }

  /**
   * Asks the payment company how to send the customer on. Companies that make their own
   * record of a payment give us its id here, and we keep it, so that asking twice does
   * not open a second payment with them.
   */
  private async step(order: Order, payment: Payment): Promise<PaymentStep> {
    const { id, reference, amountPaisa, createdAt, providerTxnId } = payment;
    if (!reference) throw new Error("A cash payment has no next step");
    const { step, providerTxnId: theirs } = await this.require(order.paymentMethod).start({
      ...{ reference, orderCode: order.code, amountPaisa: Number(amountPaisa), startedAt: createdAt, providerTxnId },
      expiresAt: this.deadline(order),
    });
    if (theirs && theirs !== providerTxnId) await this.prisma.payment.update({ where: { id }, data: { providerTxnId: theirs } });
    return step;
  }

  private require(method: PaymentMethod): PaymentProvider {
    const provider = this.provider(method);
    if (!provider) throw new Error(`${method} is not set up`);
    return provider;
  }
}
