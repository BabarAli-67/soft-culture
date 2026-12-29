import { Injectable, NotFoundException } from "@nestjs/common";
import {
  addPaisa,
  type CartLine,
  type CartQuoteRequest,
  type CartQuoteResponse,
  checkSelection,
  linePrice,
  MAX_QTY_PER_LINE,
  orderTotals,
  type PricedProduct,
  unitPrice,
} from "@sc/shared";
import { PrismaService } from "../../database/prisma.service.js";
import { DeliveryService } from "../delivery/delivery.service.js";
import { CouponsService } from "../coupons/coupons.service.js";
import { GiftCardsService } from "../gift-cards/gift-cards.service.js";
import { SubscriptionsService } from "../subscriptions/subscriptions.service.js";
import { InvalidLinesException, type UnavailableLine, UnavailableLinesException } from "./quote.problems.js";

/** What a quote needs from the shop's own settings. */
interface Settings {
  taxBps: number;
  stampsPerReward: number;
  loyaltyRewardPaisa: bigint;
}

type ProductRow = {
  id: string;
  name: string;
  basePricePaisa: bigint;
  isAvailable: boolean;
  isArchived: boolean;
  /** Which kind of drink it is, for a code that applies to only some. */
  categoryId: string | null;
  addOnGroups: {
    group: {
      id: string;
      name: string;
      type: "SINGLE" | "MULTI" | "STEPPER";
      min: number;
      max: number;
      required: boolean;
      options: { id: string; name: string; pricePaisa: bigint; isAvailable: boolean; isArchived: boolean }[];
    };
  }[];
};

/** The catalogue row in the shape @sc/shared prices. Archived options are gone, not unavailable. */
function priced(row: ProductRow): PricedProduct {
  return {
    basePricePaisa: Number(row.basePricePaisa),
    groups: row.addOnGroups.map(({ group }) => ({
      id: group.id,
      type: group.type,
      min: group.min,
      max: group.max,
      required: group.required,
      options: group.options
        .filter((option) => !option.isArchived)
        .map((option) => ({ id: option.id, pricePaisa: Number(option.pricePaisa), isAvailable: option.isAvailable })),
    })),
  };
}

@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: DeliveryService,
    private readonly coupons: CouponsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly giftCards: GiftCardsService,
  ) {}

  /**
   * Prices a cart the way the shop will charge for it. Every figure comes from
   * the catalogue as it is right now and from @sc/shared; anything the caller
   * sent about price is only used to report what has changed since they saw it
   * (AC-3.1-1).
   */
  async quote(branch: string, request: CartQuoteRequest): Promise<CartQuoteResponse> {
    const { branchId, settings } = await this.branch(branch);
    const rows = await this.products(branchId, request.lines);

    const unavailable: UnavailableLine[] = [];
    const invalid: { line: number; code: string; detail: string }[] = [];
    const lines: CartQuoteResponse["lines"] = [];
    const changes: CartQuoteResponse["changes"] = [];

    request.lines.forEach((line, index) => {
      const row = rows.get(line.productId);
      if (!row || row.isArchived) {
        unavailable.push({ line: index, productId: line.productId, reason: "ARCHIVED", name: row?.name, detail: "No longer on the menu" });
        return;
      }
      if (!row.isAvailable) {
        unavailable.push({ line: index, productId: line.productId, reason: "SOLD_OUT", name: row.name, detail: "Sold out today" });
        return;
      }

      const product = priced(row);
      const known = new Set(product.groups.flatMap((group) => group.options).map((option) => option.id));
      const strangers = line.optionIds.filter((id) => !known.has(id));
      if (strangers.length > 0) {
        invalid.push({
          line: index,
          code: "OPTION_NOT_ON_PRODUCT",
          detail: `${row.name} does not offer ${strangers.length === 1 ? "that add-on" : "those add-ons"}`,
        });
        return;
      }

      // Caught by the schema as well; kept so a caller that bypasses it still
      // gets a reason rather than a 500 from the pricing rules.
      if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > MAX_QTY_PER_LINE) {
        invalid.push({ line: index, code: "INVALID_QTY", detail: `A line holds 1 to ${MAX_QTY_PER_LINE}, not ${line.qty}` });
        return;
      }

      const problems = checkSelection(product, line.optionIds);
      const soldOutOption = problems.find((problem) => problem.code === "OPTION_UNAVAILABLE");
      if (soldOutOption) {
        const name = row.addOnGroups
          .flatMap(({ group }) => group.options)
          .find((option) => option.id === soldOutOption.optionId)?.name;
        unavailable.push({
          line: index,
          productId: line.productId,
          reason: "OPTION_SOLD_OUT",
          name: row.name,
          detail: `${name ?? "An add-on"} is unavailable`,
        });
        return;
      }
      const [first] = problems;
      if (first) {
        invalid.push({ line: index, code: first.code, detail: this.explain(first.code, row.name) });
        return;
      }

      const chosen = row.addOnGroups
        .flatMap(({ group }) => group.options.map((option) => ({ ...option, groupId: group.id })))
        .filter((option) => line.optionIds.includes(option.id));
      const unitPricePaisa = unitPrice(product, line.optionIds);

      lines.push({
        productId: row.id,
        name: row.name,
        options: chosen.map((option) => ({ id: option.id, name: option.name, pricePaisa: Number(option.pricePaisa) })),
        unitPricePaisa,
        qty: line.qty,
        ...(line.note ? { note: line.note } : {}),
        lineTotalPaisa: linePrice(product, line.optionIds, line.qty),
      });

      if (line.seenUnitPricePaisa !== undefined && line.seenUnitPricePaisa !== unitPricePaisa) {
        changes.push({ line: index, fromPaisa: line.seenUnitPricePaisa, toPaisa: unitPricePaisa });
      }
    });

    // A cart that cannot be priced is answered before one that cannot be made:
    // a quantity of nothing is a caller's bug, a sold-out drink is the day's news.
    if (invalid.length > 0) throw new InvalidLinesException(invalid);
    if (unavailable.length > 0) throw new UnavailableLinesException(unavailable);

    const { fulfilment } = request;
    const linePaisa = lines.map((line) => line.lineTotalPaisa);
    const deliveryFeePaisa =
      fulfilment.type === "DELIVERY" ? await this.delivery.fee(branch, fulfilment, addPaisa(linePaisa)) : 0;

    // A code only ever lowers what is charged, and it is worked out here, on
    // the server, from the prices the server itself has just computed.
    const coupon =
      request.couponCode === undefined
        ? undefined
        : await this.coupons.tryIt(
            branchId,
            request.couponCode,
            { lines: lines.map((line, at) => ({ productId: line.productId, categoryId: rows.get(line.productId)?.categoryId ?? null, lineTotalPaisa: linePaisa[at] ?? 0 })), deliveryFeePaisa },
            request.phone ?? null,
          );
    const off = coupon?.ok === true ? coupon : null;

    // Loyalty redemption is a straight discount line. Applies only when
    // the signed-in customer has at least the branch's stampsPerReward, and is
    // capped at the subtotal left after the coupon.
    let loyaltyDiscountPaisa = 0;
    if (request.redeemLoyalty === true && request.phone) {
      const balance = await this.loyaltyBalance(branchId, request.phone);
      if (balance && balance.stamps >= settings.stampsPerReward) {
        const subtotalPaisa = addPaisa(linePaisa);
        const roomLeft = subtotalPaisa - (off?.discountPaisa ?? 0);
        loyaltyDiscountPaisa = Math.max(0, Math.min(Number(settings.loyaltyRewardPaisa), roomLeft));
      }
    }

    // A subscription cup: worth the plan's per-cup price, capped at
    // the cheapest line's price so one cup never covers two drinks.
    let subscriptionCupDiscountPaisa = 0;
    if (request.spendCup === true && request.phone) {
      const customer = await this.prisma.customer.findUnique({
        where: { branchId_phoneE164: { branchId, phoneE164: request.phone } },
        select: { id: true },
      });
      if (customer) {
        const sub = await this.subscriptions.activeCupsSubscription(customer.id);
        if (sub) {
          const subtotalPaisa = addPaisa(linePaisa);
          const cheapestLine = Math.min(...linePaisa);
          const roomLeft = subtotalPaisa - (off?.discountPaisa ?? 0) - loyaltyDiscountPaisa;
          subscriptionCupDiscountPaisa = Math.max(0, Math.min(sub.perCupPaisa, cheapestLine, roomLeft));
        }
      }
    }

    // A gift card: applies after everything else, capped at the
    // remaining total. PIN checked here; spending itself happens inside the
    // order transaction in orders.service.
    let giftCardAppliedPaisa = 0;
    if (request.giftCard) {
      const after = addPaisa(linePaisa) - (off?.discountPaisa ?? 0) - loyaltyDiscountPaisa - subscriptionCupDiscountPaisa + (deliveryFeePaisa - (off?.deliveryOffPaisa ?? 0));
      const beforeTax = Math.max(0, after);
      // Tax is on (subtotal - discounts + delivery), so a gift card offsetting
      // the total still leaves tax calculated on the real work; the gift card
      // is a payment, not a discount, so it does not shrink the tax base.
      void beforeTax;
      giftCardAppliedPaisa = await this.giftCards.quote(branchId, request.giftCard.code, request.giftCard.pin, Number.MAX_SAFE_INTEGER);
    }

    const totals = orderTotals({
      linePaisa,
      discountPaisa: (off?.discountPaisa ?? 0) + loyaltyDiscountPaisa + subscriptionCupDiscountPaisa,
      deliveryFeePaisa: deliveryFeePaisa - (off?.deliveryOffPaisa ?? 0),
      taxBps: settings.taxBps,
    });
    // Gift card is money the customer already paid for; it reduces what they
    // owe today without changing the tax base.
    const paidByGift = Math.min(giftCardAppliedPaisa, totals.totalPaisa);
    const effectiveTotal = totals.totalPaisa - paidByGift;

    return {
      lines,
      ...totals,
      totalPaisa: effectiveTotal,
      changes,
      ...(coupon === undefined ? {} : { coupon }),
      ...(loyaltyDiscountPaisa > 0 ? { loyaltyDiscountPaisa } : {}),
      ...(subscriptionCupDiscountPaisa > 0 ? { subscriptionCupDiscountPaisa } : {}),
      ...(paidByGift > 0 ? { giftCardAppliedPaisa: paidByGift } : {}),
    };
  }

  private explain(code: string, name: string): string {
    switch (code) {
      case "GROUP_REQUIRED":
        return `${name} needs a choice that is missing`;
      case "TOO_FEW_OPTIONS":
        return `${name} needs more add-ons chosen`;
      case "TOO_MANY_OPTIONS":
        return `${name} has more add-ons chosen than it allows`;
      default:
        return `${name} cannot be made from those choices`;
    }
  }

  private async branch(slug: string): Promise<{ branchId: string; settings: Settings }> {
    const found = await this.prisma.branch.findUnique({
      where: { slug },
      select: { id: true, settings: { select: { taxBps: true, stampsPerReward: true, loyaltyRewardPaisa: true } } },
    });
    if (!found) throw new NotFoundException("No such branch");
    // A branch without settings cannot be priced; the seed always writes them.
    if (!found.settings) throw new NotFoundException("That branch is not open for orders yet");
    return {
      branchId: found.id,
      settings: {
        taxBps: found.settings.taxBps,
        stampsPerReward: found.settings.stampsPerReward,
        loyaltyRewardPaisa: found.settings.loyaltyRewardPaisa,
      },
    };
  }

  /** Current stamps for the signed-in customer, or null when none or no phone. */
  async loyaltyBalance(branchId: string, phoneE164: string | null): Promise<{ customerId: string; stamps: number } | null> {
    if (!phoneE164) return null;
    const customer = await this.prisma.customer.findUnique({
      where: { branchId_phoneE164: { branchId, phoneE164 } },
      select: { id: true },
    });
    if (!customer) return null;
    const agg = await this.prisma.loyaltyEntry.aggregate({ where: { customerId: customer.id }, _sum: { stamps: true } });
    return { customerId: customer.id, stamps: agg._sum.stamps ?? 0 };
  }

  private async products(branchId: string, lines: readonly CartLine[]): Promise<Map<string, ProductRow>> {
    const ids = [...new Set(lines.map((line) => line.productId))];
    const rows = await this.prisma.product.findMany({
      where: { branchId, id: { in: ids } },
      select: {
        id: true,
        name: true,
        basePricePaisa: true,
        isAvailable: true,
        isArchived: true,
        // A code for one kind of drink needs to know which kind each line is.
        categoryId: true,
        addOnGroups: {
          orderBy: [{ sortOrder: "asc" }, { groupId: "asc" }],
          select: {
            group: {
              select: {
                id: true,
                name: true,
                type: true,
                min: true,
                max: true,
                required: true,
                options: {
                  orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
                  select: { id: true, name: true, pricePaisa: true, isAvailable: true, isArchived: true },
                },
              },
            },
          },
        },
      },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }
}
