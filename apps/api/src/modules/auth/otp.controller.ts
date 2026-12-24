import { Body, Controller, Header, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTooManyRequestsResponse, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { type OtpVerifyRequest, otpVerifyRequestSchema, type OtpVerifyResponse, otpVerifyResponseSchema } from "@sc/shared";
import { PhoneCodesService } from "../payments/phone-codes.service.js";

/** Guessing six digits is cheap, so the caller is held back as well as the code. */
const VERIFY_LIMIT = { default: { ttl: 60_000, limit: 10 } };

/**
 * Checks a phone code on its own, for a screen that asks for the code before
 * it has an order to place. The code is not used up here: the order that
 * follows still has to present it, and all three guesses are shared.
 */
@Controller("otp")
export class OtpController {
  constructor(private readonly codes: PhoneCodesService) {}

  @Post("verify")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(VERIFY_LIMIT)
  @ApiOperation({ summary: "Check the 6-digit code sent to a phone" })
  @ApiOkResponse({ standardSchema: otpVerifyResponseSchema })
  @ApiUnprocessableEntityResponse({ description: "`code` is PHONE_CODE_WRONG: wrong, too old, or out of tries" })
  @ApiTooManyRequestsResponse({ description: "Ten tries a minute per caller" })
  async verify(@Body({ schema: otpVerifyRequestSchema }) { phone, code }: OtpVerifyRequest): Promise<OtpVerifyResponse> {
    await this.codes.check(phone, code);
    return { verified: true };
  }
}
