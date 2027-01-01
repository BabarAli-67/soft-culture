import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Param, Post, Query } from "@nestjs/common";
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type CheckoutOptionsResponse,
  checkoutOptionsResponseSchema,
  idempotencyKeySchema,
  orderCodeSchema,
  type OrderCreateRequest,
  orderCreateRequestSchema,
  type OrderCreateResponse,
  orderCreateResponseSchema,
  type OrderReceiptRequest,
  orderReceiptRequestSchema,
  type OrderReceiptResponse,
  orderReceiptResponseSchema,
  phoneSchema,
  type TrackingResponse,
  trackingResponseSchema,
} from "@sc/shared";
import { z } from "zod";
import { ValidationProblem } from "../../common/validation.js";
import { type BranchQuery, branchQuerySchema } from "../shop/branch.js";
import { OrdersService } from "./orders.service.js";

const ORDER_LIMIT = { default: { ttl: 60_000, limit: 20 } };
/** Low, because the only other way in is guessing a code and a phone number. */
const RECEIPT_LIMIT = { default: { ttl: 60_000, limit: 10 } };
/** Lower still (AC-3.7-2): this one also hands out a pass for the live updates. */
const TRACK_LIMIT = { default: { ttl: 60_000, limit: 5 } };

// Phone is optional: when omitted, the lookup is by order number only and the
// response is limited by the receipt schema to items + status + totals — no
// address, name or phone. So giving anyone the code reveals only the public
// receipt, and passing the right phone proves ownership (rider contact, etc.).
const trackQuerySchema = z.object({ phone: phoneSchema.optional() });

const codeParamSchema = z.object({ code: orderCodeSchema });

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get("options")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "How a customer may pay, and where the shop delivers from" })
  @ApiOkResponse({ standardSchema: checkoutOptionsResponseSchema })
  @ApiNotFoundResponse({ description: "No such branch" })
  options(@Query({ schema: branchQuerySchema }) { branch }: BranchQuery): Promise<CheckoutOptionsResponse> {
    return this.orders.options(branch);
  }

  @Post()
  @Throttle(ORDER_LIMIT)
  @ApiOperation({ summary: "Place an order. The same Idempotency-Key always gives the same order, for 24 hours" })
  @ApiHeader({ name: "Idempotency-Key", required: true, description: "A UUID: one per checkout attempt, reused when retrying it" })
  @ApiCreatedResponse({ standardSchema: orderCreateResponseSchema })
  @ApiConflictResponse({
    description: "`code` is SHOP_CLOSED, or TOTAL_CHANGED with the new `quote`. Otherwise `unavailable` lists drinks that cannot be made",
  })
  @ApiUnprocessableEntityResponse({ description: "A field is wrong, the address is out of range, the payment method is off, cash is over its limit (CASH_LIMIT) or the phone code is missing or wrong (PHONE_CODE_REQUIRED, PHONE_CODE_WRONG): see `code`" })
  create(
    @Headers("idempotency-key") header: string | undefined,
    @Body({ schema: orderCreateRequestSchema }) request: OrderCreateRequest,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
  ): Promise<OrderCreateResponse> {
    const key = idempotencyKeySchema.safeParse(header);
    if (!key.success) throw new ValidationProblem([{ path: "Idempotency-Key", message: "Send a UUID in this header" }]);
    return this.orders.create(branch, key.data.toLowerCase(), request);
  }

  @Get(":code/track")
  @Header("Cache-Control", "no-store")
  @Throttle(TRACK_LIMIT)
  @ApiOperation({ summary: "Where the order has got to, for whoever knows the phone number on it" })
  @ApiOkResponse({ standardSchema: trackingResponseSchema })
  @ApiNotFoundResponse({ description: "No order has that code and that phone number. The same answer either way" })
  track(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: trackQuerySchema }) { phone }: z.infer<typeof trackQuerySchema>,
  ): Promise<TrackingResponse> {
    return this.orders.track(code, phone ?? null);
  }

  @Post(":code/receipt")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(RECEIPT_LIMIT)
  @ApiOperation({ summary: "What was ordered, for whoever knows the phone number on it" })
  @ApiOkResponse({ standardSchema: orderReceiptResponseSchema })
  @ApiNotFoundResponse({ description: "No order has that code and that phone number" })
  receipt(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Body({ schema: orderReceiptRequestSchema }) { phone }: OrderReceiptRequest,
  ): Promise<OrderReceiptResponse> {
    return this.orders.receipt(code, phone);
  }
}
