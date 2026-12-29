import { BadRequestException, ConflictException, HttpException, HttpStatus } from "@nestjs/common";
import type { AdminOrderDetail, OrderStatus } from "@sc/shared";

/** Each carries a `code`, so the screen can tell one refusal from another. */

/** No If-Match header. Acting without saying which version you saw is never allowed. */
export class VersionRequiredException extends HttpException {
  constructor() {
    super(
      { message: "Send If-Match with the version of the order you are looking at", members: { code: "VERSION_REQUIRED" } },
      // 428: do it again, this time saying which version you saw.
      HttpStatus.PRECONDITION_REQUIRED,
    );
  }
}

/**
 * Somebody else changed the order first. The whole order as it now stands comes
 * back with the refusal, so the screen can show the truth without asking again.
 */
export class OrderChangedException extends ConflictException {
  constructor(order: AdminOrderDetail) {
    super({
      message: "Somebody else changed this order while you had it open. Here it is as it stands now",
      members: { code: "ORDER_CHANGED", order },
    });
  }
}

/** The order cannot make that move, whoever is asking. */
export class IllegalMoveException extends ConflictException {
  constructor(from: OrderStatus, to: OrderStatus, why: string) {
    super({ message: why, members: { code: "ILLEGAL_MOVE", from, to } });
  }
}

/** The action does not fit this order: a rider for a pickup, cash for a card order. */
export class WrongOrderException extends BadRequestException {
  constructor(message: string) {
    super({ message, members: { code: "WRONG_ORDER" } });
  }
}
