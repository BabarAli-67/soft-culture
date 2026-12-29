/**
 * The discount-code rules.
 *
 * Every one of them is plain arithmetic over whole paisa, with no clock and no
 * database: the day, the cart and the coupon are all passed in. That is what
 * lets the cart show the same figure the server will charge — and why the
 * browser showing a discount never means the discount was given. The server
 * runs these same functions again when the order is placed, over the prices in
 * the catalogue at that moment, and that answer is the one that counts.
 */
import { basisPointsOf } from "./money.js";

export const COUPON_KINDS = ["PERCENT", "FIXED", "FREE_DELIVERY"] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

export const COUPON_SCOPES = ["ALL", "CATEGORY", "PRODUCT"] as const;
export type CouponScope = (typeof COUPON_SCOPES)[number];

export const KIND_WORDS: Record<CouponKind, string> = {
  PERCENT: "A share off",
  FIXED: "An amount off",
  FREE_DELIVERY: "Free delivery",
};

export const SCOPE_WORDS: Record<CouponScope, string> = {
  ALL: "Anything on the menu",
  CATEGORY: "Certain kinds of drink",
  PRODUCT: "Certain drinks",
};

/** A code is three to thirty-two letters and digits. No spaces, no punctuation. */
export const LEAST_CODE = 3;
export const MOST_CODE = 32;

/**
 * What a typed code really is.
 *
 * Spaces anywhere go, including the ones people put in the middle, and case
 * stops mattering. "  save 20 " and "SAVE20" are the same code.
 */
export function tidyCode(typed: string): string {
  return typed.replace(/\s+/gu, "").toUpperCase();
}

export function codeProblem(typed: string): "TOO_SHORT" | "TOO_LONG" | "BAD_LETTERS" | null {
  const code = tidyCode(typed);
  if (code.length < LEAST_CODE) return "TOO_SHORT";
  if (code.length > MOST_CODE) return "TOO_LONG";
  return /^[A-Z0-9]+$/u.test(code) ? null : "BAD_LETTERS";
}

/**
 * A coupon as the rules need to see it: its terms, without its id or the rest
 * of what the database keeps about it. `Coupon` itself is the wire shape.
 */
export interface CouponTerms {
  code: string;
  kind: CouponKind;
  /** Basis points for PERCENT, paisa for FIXED, ignored for FREE_DELIVERY. */
  value: number;
  minOrderPaisa: number;
  maxDiscountPaisa: number | null;
  totalCap: number | null;
  perCustomerCap: number | null;
  used: number;
  startsAt: string;
  endsAt: string;
  scope: CouponScope;
  categoryIds: readonly string[];
  productIds: readonly string[];
  firstOrderOnly: boolean;
  stackable: boolean;
  isActive: boolean;
}

/** One line of a cart, as much of it as a discount cares about. */
export interface CouponLine {
  productId: string;
  categoryId: string | null;
  /** The line's own total, add-ons included. Discounts come off this. */
  lineTotalPaisa: number;
}

/** Everything about the order that a coupon is judged against. */
export interface Basket {
  lines: readonly CouponLine[];
  deliveryFeePaisa: number;
  /** How many times this phone has used this code already. */
  usedByCustomer: number;
  /** Whether this phone has ordered before. */
  hasOrderedBefore: boolean;
  /** Now, as an instant. */
  at: string;
}

export const COUPON_REFUSALS = [
  "NO_SUCH_CODE",
  "SWITCHED_OFF",
  "NOT_STARTED",
  "EXPIRED",
  "ALL_USED",
  "YOU_HAVE_USED_IT",
  "FIRST_ORDER_ONLY",
  "ORDER_TOO_SMALL",
  "NOTHING_IT_APPLIES_TO",
  "NO_DELIVERY_TO_DISCOUNT",
] as const;
export type CouponRefusal = (typeof COUPON_REFUSALS)[number];

/** Why a code was refused, in words a customer reads. */
export function refusalWords(why: CouponRefusal, coupon?: Pick<CouponTerms, "minOrderPaisa">): string {
  switch (why) {
    case "NO_SUCH_CODE":
      return "That code does not exist.";
    case "SWITCHED_OFF":
      return "That code is not in use.";
    case "NOT_STARTED":
      return "That code has not started yet.";
    case "EXPIRED":
      return "That code has run out of time.";
    case "ALL_USED":
      return "That code has been used up.";
    case "YOU_HAVE_USED_IT":
      return "You have already used that code.";
    case "FIRST_ORDER_ONLY":
      return "That code is for a first order only.";
    case "ORDER_TOO_SMALL":
      return coupon === undefined
        ? "Your order is too small for that code."
        : `That code needs an order of at least Rs ${Math.round(coupon.minOrderPaisa / 100)}.`;
    case "NOTHING_IT_APPLIES_TO":
      return "That code does not apply to anything in your cart.";
    case "NO_DELIVERY_TO_DISCOUNT":
      return "That code takes the delivery charge off, and this order has none.";
  }
}

/** The lines a coupon applies to. For ALL, every line. */
export function linesFor(coupon: CouponTerms, lines: readonly CouponLine[]): CouponLine[] {
  if (coupon.scope === "ALL") return [...lines];
  if (coupon.scope === "PRODUCT") return lines.filter((line) => coupon.productIds.includes(line.productId));
  return lines.filter((line) => line.categoryId !== null && coupon.categoryIds.includes(line.categoryId));
}

export interface Discount {
  /** What comes off the lines. Never more than the lines they apply to. */
  discountPaisa: number;
  /** What comes off the delivery charge. */
  deliveryOffPaisa: number;
}

/**
 * What a coupon takes off, given the lines it applies to.
 *
 * A percentage is taken from the lines it covers, not from the whole cart, so
 * a code for one category cannot discount the rest of the order. A fixed
 * amount is capped at what those lines come to, so a Rs 500 code on a Rs 300
 * order takes Rs 300 and never leaves the shop owing money.
 */
export function discountOf(coupon: CouponTerms, basket: Basket): Discount {
  if (coupon.kind === "FREE_DELIVERY") {
    return { discountPaisa: 0, deliveryOffPaisa: basket.deliveryFeePaisa };
  }
  const covered = linesFor(coupon, basket.lines).reduce((sum, line) => sum + line.lineTotalPaisa, 0);
  const raw = coupon.kind === "PERCENT" ? basisPointsOf(covered, coupon.value) : coupon.value;
  const capped = coupon.maxDiscountPaisa === null ? raw : Math.min(raw, coupon.maxDiscountPaisa);
  return { discountPaisa: Math.max(0, Math.min(capped, covered)), deliveryOffPaisa: 0 };
}

export type CouponAnswer =
  | { ok: true; discount: Discount }
  | { ok: false; why: CouponRefusal };

/**
 * Whether a coupon may be used on this basket, and for how much.
 *
 * The order of the checks is deliberate: what is wrong with the code comes
 * before what is wrong with the cart, so somebody is told "that code has
 * expired" rather than "your order is too small" for a code that could never
 * have worked anyway.
 */
export function checkCoupon(coupon: CouponTerms, basket: Basket): CouponAnswer {
  if (!coupon.isActive) return { ok: false, why: "SWITCHED_OFF" };
  if (basket.at < coupon.startsAt) return { ok: false, why: "NOT_STARTED" };
  if (basket.at > coupon.endsAt) return { ok: false, why: "EXPIRED" };
  if (coupon.totalCap !== null && coupon.used >= coupon.totalCap) return { ok: false, why: "ALL_USED" };
  if (coupon.perCustomerCap !== null && basket.usedByCustomer >= coupon.perCustomerCap) {
    return { ok: false, why: "YOU_HAVE_USED_IT" };
  }
  if (coupon.firstOrderOnly && basket.hasOrderedBefore) return { ok: false, why: "FIRST_ORDER_ONLY" };

  const subtotal = basket.lines.reduce((sum, line) => sum + line.lineTotalPaisa, 0);
  if (subtotal < coupon.minOrderPaisa) return { ok: false, why: "ORDER_TOO_SMALL" };

  if (coupon.kind === "FREE_DELIVERY" && basket.deliveryFeePaisa <= 0) {
    return { ok: false, why: "NO_DELIVERY_TO_DISCOUNT" };
  }
  if (coupon.kind !== "FREE_DELIVERY" && linesFor(coupon, basket.lines).length === 0) {
    return { ok: false, why: "NOTHING_IT_APPLIES_TO" };
  }

  const discount = discountOf(coupon, basket);
  // A code that works out to nothing is refused rather than shown as applied,
  // because "applied, Rs 0 off" reads as a bug to the person who typed it.
  if (discount.discountPaisa === 0 && discount.deliveryOffPaisa === 0) {
    return { ok: false, why: "NOTHING_IT_APPLIES_TO" };
  }
  return { ok: true, discount };
}

/** A percentage, for a screen: 1500 basis points reads as 15%. */
export const percentOf = (basisPoints: number): number => Math.round(basisPoints / 10) / 10;
/** And back again. */
export const basisPointsFrom = (percent: number): number => Math.round(percent * 100);
