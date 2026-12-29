import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  type Basket,
  type Coupon,
  type CouponLine,
  type CouponTerms,
  type CouponTried,
  type CouponWrite,
  type RedemptionList,
  checkCoupon,

  refusalWords,
  tidyCode,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { Clock } from "../shop/clock.js";

/** What a claim needs to know about the order being placed. */
export interface Claim {
  couponId: string;
  orderId: string;
  phoneE164: string;
  discountPaisa: number;
}

/** A coupon row, with the terms the rules read. */
type Row = {
  id: string;
  code: string;
  kind: CouponTerms["kind"];
  value: number;
  minOrderPaisa: bigint;
  maxDiscountPaisa: bigint | null;
  totalCap: number | null;
  perCustomerCap: number | null;
  used: number;
  startsAt: Date;
  endsAt: Date;
  scope: CouponTerms["scope"];
  categoryIds: string[];
  productIds: string[];
  firstOrderOnly: boolean;
  stackable: boolean;
  isActive: boolean;
};

export const termsOf = (row: Row): CouponTerms => ({
  code: row.code,
  kind: row.kind,
  value: row.value,
  minOrderPaisa: Number(row.minOrderPaisa),
  maxDiscountPaisa: row.maxDiscountPaisa === null ? null : Number(row.maxDiscountPaisa),
  totalCap: row.totalCap,
  perCustomerCap: row.perCustomerCap,
  used: row.used,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  scope: row.scope,
  categoryIds: row.categoryIds,
  productIds: row.productIds,
  firstOrderOnly: row.firstOrderOnly,
  stackable: row.stackable,
  isActive: row.isActive,
});

/**
 * Discount codes, as the shop applies them.
 *
 * The rules themselves live in @sc/shared and are run twice: once when the
 * cart is priced, so the customer sees what they will pay, and once when the
 * order is placed, over the catalogue as it stands at that moment. The second
 * run is the one that counts — a discount shown in a browser was never given,
 * only promised, and nothing the browser sends about money is believed.
 */
@Injectable()
export class CouponsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** A branch's id from its slug. */
  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (branch === null) throw new NotFoundException("No such branch");
    return branch.id;
  }

  /** The coupon behind a typed code, or null. Case and spaces do not matter. */
  async find(branchId: string, typed: string): Promise<Row | null> {
    return this.prisma.coupon.findUnique({ where: { branchId_code: { branchId, code: tidyCode(typed) } } });
  }

  /**
   * Works out what a code does to a basket, and says so in words.
   *
   * This is a read. Nothing is claimed and nothing is held: two people may
   * both be told a code works when only one use is left, and the one who
   * places an order first gets it. Holding a use at the cart would mean an
   * abandoned cart could lock a code up for an hour.
   */
  async tryIt(branchId: string, typed: string, basket: Omit<Basket, "at" | "usedByCustomer" | "hasOrderedBefore">, phone: string | null): Promise<CouponTried> {
    const code = tidyCode(typed);
    const row = await this.find(branchId, code);
    if (row === null) return { ok: false, code, why: "NO_SUCH_CODE", says: refusalWords("NO_SUCH_CODE") };

    const whole = await this.basketFor(branchId, row.id, basket, phone);
    const terms = termsOf(row);
    const answer = checkCoupon(terms, whole);
    if (!answer.ok) return { ok: false, code, why: answer.why, says: refusalWords(answer.why, terms) };

    return {
      ok: true,
      code,
      kind: row.kind,
      discountPaisa: answer.discount.discountPaisa,
      deliveryOffPaisa: answer.discount.deliveryOffPaisa,
      says: this.saysWhat(row.kind, answer.discount),
    };
  }

  private saysWhat(kind: CouponTerms["kind"], discount: { discountPaisa: number; deliveryOffPaisa: number }): string {
    if (kind === "FREE_DELIVERY") return "Delivery is on us.";
    return `Rs ${Math.round(discount.discountPaisa / 100)} off.`;
  }

  /** Fills in what only the database knows: how often this phone has used it, and whether they are new. */
  private async basketFor(
    branchId: string,
    couponId: string,
    basket: Omit<Basket, "at" | "usedByCustomer" | "hasOrderedBefore">,
    phone: string | null,
  ): Promise<Basket> {
    if (phone === null) {
      return { ...basket, at: this.clock.now().toISOString(), usedByCustomer: 0, hasOrderedBefore: false };
    }
    const [usedByCustomer, orders] = await Promise.all([
      this.prisma.redemption.count({ where: { couponId, phoneE164: phone } }),
      this.prisma.order.count({ where: { branchId, customer: { phoneE164: phone }, placedAt: { not: null } } }),
    ]);
    return { ...basket, at: this.clock.now().toISOString(), usedByCustomer, hasOrderedBefore: orders > 0 };
  }

  /**
   * Works the discount out again at the moment of placing, over the prices the
   * server itself has just computed, and says what to claim.
   *
   * Returns null when the code no longer works — a code that expired between
   * the cart and the button, or that somebody else just used up. The order
   * still goes through, at full price; refusing to sell somebody coffee
   * because their discount lapsed would be the wrong trade.
   */
  async settle(
    branchId: string,
    typed: string | undefined,
    lines: readonly CouponLine[],
    deliveryFeePaisa: number,
    phone: string,
  ): Promise<{ row: Row; discountPaisa: number; deliveryOffPaisa: number } | null> {
    if (typed === undefined) return null;
    const row = await this.find(branchId, typed);
    if (row === null) return null;

    const basket = await this.basketFor(branchId, row.id, { lines, deliveryFeePaisa }, phone);
    const answer = checkCoupon(termsOf(row), basket);
    if (!answer.ok) return null;
    return { row, discountPaisa: answer.discount.discountPaisa, deliveryOffPaisa: answer.discount.deliveryOffPaisa };
  }

  /**
   * Takes one use of a code, inside the order's own transaction.
   *
   * The claim is a single statement that raises the count only while the count
   * is still under the cap. Two people placing an order at the same instant
   * both run it; PostgreSQL serialises the two updates on the row, so the
   * second sees the first's count and its WHERE no longer holds. It changes no
   * rows, this returns false, and the order is placed at full price. No lock
   * is taken in advance and no use is ever lost to a crash, because the claim
   * and the order are the same transaction.
   */
  async claim(tx: Prisma.TransactionClient, claim: Claim, totalCap: number | null): Promise<boolean> {
    const taken =
      totalCap === null
        ? await tx.$executeRaw`UPDATE "coupons" SET "used" = "used" + 1 WHERE "id" = ${claim.couponId}::uuid`
        : await tx.$executeRaw`UPDATE "coupons" SET "used" = "used" + 1 WHERE "id" = ${claim.couponId}::uuid AND "used" < ${totalCap}`;
    if (taken === 0) return false;

    await tx.redemption.create({
      data: {
        couponId: claim.couponId,
        orderId: claim.orderId,
        phoneE164: claim.phoneE164,
        discountPaisa: BigInt(claim.discountPaisa),
      },
    });
    return true;
  }

  /**
   * Gives a use back when an order is cancelled.
   *
   * The redemption row goes and the count comes down, both in the caller's
   * transaction. Cancelling twice gives nothing back twice: the first delete
   * takes the row, and the second finds none and stops.
   */
  async release(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    const { count } = await tx.redemption.deleteMany({ where: { orderId } });
    if (count === 0) return;
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { couponCode: true, branchId: true } });
    if (order?.couponCode == null) return;
    await tx.$executeRaw`
      UPDATE "coupons" SET "used" = "used" - 1
      WHERE "branchId" = ${order.branchId}::uuid AND "code" = ${order.couponCode} AND "used" > 0`;
  }

  /* ----------------------------------------------------- what the panel does */

  private asCoupon(row: Row): Coupon {
    // The wire shape takes plain arrays; the rules take them read-only.
    return { ...termsOf(row), id: row.id, categoryIds: [...row.categoryIds], productIds: [...row.productIds] };
  }

  async list(branchId: string): Promise<{ coupons: Coupon[] }> {
    const rows = await this.prisma.coupon.findMany({
      where: { branchId },
      orderBy: [{ isActive: "desc" }, { endsAt: "desc" }],
      take: 200,
    });
    return { coupons: rows.map((row) => this.asCoupon(row)) };
  }

  async get(branchId: string, id: string): Promise<Row> {
    const row = await this.prisma.coupon.findFirst({ where: { id, branchId } });
    if (row === null) throw new NotFoundException("No such code");
    return row;
  }

  async add(branchId: string, body: CouponWrite): Promise<{ coupons: Coupon[] }> {
    const taken = await this.prisma.coupon.findUnique({
      where: { branchId_code: { branchId, code: body.code } },
      select: { id: true },
    });
    if (taken !== null) throw new ConflictException(`${body.code} is already a code here.`);

    await this.prisma.coupon.create({
      data: {
        branchId,
        code: body.code,
        kind: body.kind,
        value: body.value,
        minOrderPaisa: BigInt(body.minOrderPaisa),
        maxDiscountPaisa: body.maxDiscountPaisa === null ? null : BigInt(body.maxDiscountPaisa),
        totalCap: body.totalCap,
        perCustomerCap: body.perCustomerCap,
        startsAt: new Date(body.startsAt),
        endsAt: new Date(body.endsAt),
        scope: body.scope,
        categoryIds: body.categoryIds,
        productIds: body.productIds,
        firstOrderOnly: body.firstOrderOnly,
        stackable: body.stackable,
      },
    });
    return this.list(branchId);
  }

  async setActive(branchId: string, id: string, isActive: boolean): Promise<{ coupons: Coupon[] }> {
    await this.get(branchId, id);
    await this.prisma.coupon.update({ where: { id }, data: { isActive } });
    return this.list(branchId);
  }

  /** Who used a code, and for how much. */
  async redemptions(branchId: string, id: string): Promise<RedemptionList> {
    const row = await this.get(branchId, id);
    const used = await this.prisma.redemption.findMany({
      where: { couponId: id },
      include: { order: { select: { code: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return {
      coupon: this.asCoupon(row),
      redemptions: used.map((one) => ({
        id: one.id,
        orderCode: one.order.code,
        phoneE164: one.phoneE164,
        discountPaisa: Number(one.discountPaisa),
        createdAt: one.createdAt.toISOString(),
      })),
    };
  }
}
