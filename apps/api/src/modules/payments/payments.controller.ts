import { Body, Controller, Header, HttpCode, HttpStatus, Param, Post, Query } from "@nestjs/common";
import { ApiConflictResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTooManyRequestsResponse, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  orderCodeSchema,
  type OrderPayRequest,
  orderPayRequestSchema,
  type OrderPayResponse,
  orderPayResponseSchema,
  type PhoneCodeRequest,
  phoneCodeRequestSchema,
  type PhoneCodeResponse,
  phoneCodeResponseSchema,
} from "@sc/shared";
import { z } from "zod";
import { type BranchQuery, branchQuerySchema } from "../shop/branch.js";
import { PaymentsService } from "./payments.service.js";
import { PhoneCodesService } from "./phone-codes.service.js";

const PAY_LIMIT = { default: { ttl: 60_000, limit: 10 } };
/** Per caller, on top of the limit per phone: each code costs money and reaches a real person. */
const CODE_LIMIT = { default: { ttl: 60_000, limit: 5 } };

const codeParamSchema = z.object({ code: orderCodeSchema });

@Controller()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly codes: PhoneCodesService,
  ) {}

  @Post("orders/:code/pay")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(PAY_LIMIT)
  @ApiOperation({ summary: "Try again to pay for an order that is still waiting, the same way or another way" })
  @ApiOkResponse({ standardSchema: orderPayResponseSchema })
  @ApiNotFoundResponse({ description: "No order has that code and that phone number" })
  @ApiConflictResponse({ description: "`code` is NOT_PAYABLE: already paid, cancelled, or being checked by the shop" })
  async pay(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Body({ schema: orderPayRequestSchema }) { phone, paymentMethod }: OrderPayRequest,
  ): Promise<OrderPayResponse> {
    return { payment: await this.payments.retry(code, phone, paymentMethod) };
  }

  @Post("otp/request")
  @HttpCode(HttpStatus.OK)
  @Throttle(CODE_LIMIT)
  @ApiOperation({ summary: "Send a 6-digit code to a phone, before a cash order" })
  @ApiOkResponse({ standardSchema: phoneCodeResponseSchema })
  @ApiTooManyRequestsResponse({ description: "Three codes per phone in ten minutes" })
  @ApiUnprocessableEntityResponse({ description: "The phone is wrong, or `code` is PHONE_CODE_NOT_NEEDED" })
  requestCode(
    @Body({ schema: phoneCodeRequestSchema }) { phone }: PhoneCodeRequest,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
  ): Promise<PhoneCodeResponse> {
    return this.codes.send(branch, phone);
  }
}
