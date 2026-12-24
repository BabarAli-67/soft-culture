import { ConflictException, UnprocessableEntityException } from "@nestjs/common";

/** One cart line the shop cannot make right now, and why. */
export interface UnavailableLine {
  line: number;
  productId: string;
  reason: "ARCHIVED" | "SOLD_OUT" | "OPTION_SOLD_OUT";
  name?: string;
  detail?: string;
}

/**
 * 409: everything about the request is well formed, but the shop cannot make
 * it at this moment. The lines are listed so the cart can mark them without
 * asking the customer to work out which drink is the problem.
 */
export class UnavailableLinesException extends ConflictException {
  constructor(readonly lines: UnavailableLine[]) {
    super({
      message:
        lines.length === 1
          ? `${lines[0]?.name ?? "One drink"} is not available right now`
          : `${lines.length} drinks are not available right now`,
      members: { unavailable: lines },
    });
  }
}

/**
 * 422: the request itself does not make sense — an option that belongs to
 * another drink, or a quantity no line may have. A cart in that state is a bug
 * on the caller's side, not a change in the shop.
 */
export class InvalidLinesException extends UnprocessableEntityException {
  constructor(readonly problems: { line: number; code: string; detail: string }[]) {
    super({ message: problems[0]?.detail ?? "The cart cannot be priced", members: { problems } });
  }
}
