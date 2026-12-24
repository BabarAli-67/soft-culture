import { Body, Controller, HttpCode, HttpStatus, Post, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { type DeliveryQuoteRequest, deliveryQuoteRequestSchema, type DeliveryQuoteResponse, deliveryQuoteResponseSchema } from "@sc/shared";
import { type BranchQuery, branchQuerySchema } from "../shop/branch.js";
import { DeliveryService } from "./delivery.service.js";

/** Every new address costs a call to the map service. */
const QUOTE_LIMIT = { default: { ttl: 60_000, limit: 30 } };

@Controller("delivery")
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Post("quote")
  @HttpCode(HttpStatus.OK)
  @Throttle(QUOTE_LIMIT)
  @ApiOperation({ summary: "How far an address is, whether we deliver there and what it costs" })
  @ApiOkResponse({ standardSchema: deliveryQuoteResponseSchema })
  @ApiUnprocessableEntityResponse({ description: "The point is outside Pakistan, or no road goes there: see `code`" })
  @ApiServiceUnavailableResponse({ description: "The distance cannot be worked out right now. Offer pickup" })
  quote(
    @Body({ schema: deliveryQuoteRequestSchema }) point: DeliveryQuoteRequest,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
  ): Promise<DeliveryQuoteResponse> {
    return this.delivery.quote(branch, point);
  }
}
