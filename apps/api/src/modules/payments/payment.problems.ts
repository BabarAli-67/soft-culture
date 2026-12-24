import { ConflictException, HttpException, HttpStatus, ServiceUnavailableException, UnprocessableEntityException } from "@nestjs/common";
import { formatRs } from "@sc/shared";

/** Each carries a `code`, because the checkout answers every one differently. */

export class CashLimitException extends UnprocessableEntityException {
  constructor(capPaisa: number) {
    super({ message: `We take cash for orders up to ${formatRs(capPaisa)}`, members: { code: "CASH_LIMIT", capPaisa } });
  }
}

export class PhoneCodeException extends UnprocessableEntityException {
  constructor(code: "PHONE_CODE_REQUIRED" | "PHONE_CODE_WRONG") {
    const message = code === "PHONE_CODE_REQUIRED" ? "Enter the code we send to your phone" : "That code is wrong or too old. Ask for a new one";
    super({ message, members: { code } });
  }
}

export class PhoneCodeNotNeededException extends UnprocessableEntityException {
  constructor() {
    super({ message: "This shop does not ask for a phone code", members: { code: "PHONE_CODE_NOT_NEEDED" } });
  }
}

export class TooManyCodesException extends HttpException {
  constructor() {
    super({ message: "We have sent several codes already. Wait ten minutes, then ask again", members: { code: "TOO_MANY_CODES" } }, HttpStatus.TOO_MANY_REQUESTS);
  }
}

export class CodeNotSentException extends ServiceUnavailableException {
  constructor() {
    super({ message: "We could not send a code right now. Please try again shortly", members: { code: "CODE_NOT_SENT" } });
  }
}

/** The payment company is not answering, or is closed for maintenance. */
export class ProviderDownException extends ServiceUnavailableException {
  constructor() {
    super({
      message: "That way to pay is not working just now. Please try again in a few minutes, or choose another way to pay.",
      members: { code: "PAYMENT_PROVIDER_DOWN" },
    });
  }
}

export class NotPayableException extends ConflictException {
  constructor() {
    super({ message: "This order is not waiting for a payment any more", members: { code: "NOT_PAYABLE" } });
  }
}
