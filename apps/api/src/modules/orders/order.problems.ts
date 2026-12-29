import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import type { CartQuoteResponse } from "@sc/shared";

/** Each carries a `code`, because the checkout answers every one differently. */

export class ShopClosedException extends ConflictException {
  constructor(nextOpenAt: string | undefined) {
    super({ message: "The shop is closed, so it cannot take orders right now", members: { code: "SHOP_CLOSED", nextOpenAt } });
  }
}

/** Not an error to hide: the customer has to see the new prices and agree to them. */
export class TotalChangedException extends ConflictException {
  constructor(quote: CartQuoteResponse) {
    super({ message: "The total has changed since you reviewed it", members: { code: "TOTAL_CHANGED", quote } });
  }
}

export class PaymentMethodException extends UnprocessableEntityException {
  constructor() {
    super({ message: "That way to pay is not available", members: { code: "PAYMENT_METHOD_UNAVAILABLE" } });
  }
}

export class ReusedKeyException extends UnprocessableEntityException {
  constructor() {
    super({ message: "This Idempotency-Key was already used for a different order", members: { code: "IDEMPOTENCY_KEY_REUSED" } });
  }
}

/** Two people moved the same order at once. The first change stands. */
export class OrderMovedException extends ConflictException {
  constructor() {
    super({ message: "This order was just changed by somebody else. Open it again to see where it is", members: { code: "ORDER_MOVED" } });
  }
}

/**
 * The last use of a code went to somebody else between the cart and the
 * button. Never reaches the customer as itself: the order is re-priced at full
 * price and they are asked to confirm the new total.
 */
export class CouponGoneException extends Error {
  constructor() {
    super("That code has just been used up");
    this.name = "CouponGoneException";
  }
}
