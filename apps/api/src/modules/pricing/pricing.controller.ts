import { Body, Controller, HttpCode, HttpStatus, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiConflictResponse, ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { type CartQuoteRequest, cartQuoteRequestSchema, type CartQuoteResponse, cartQuoteResponseSchema } from "@sc/shared";
import { type BranchQuery, branchQuerySchema } from "../shop/branch.js";
import { PricingService } from "./pricing.service.js";

/** Heavier than a catalogue read and called on every change in the cart. */
const QUOTE_LIMIT = { default: { ttl: 60_000, limit: 60 } };

@Controller("cart")
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Post("quote")
  @HttpCode(HttpStatus.OK)
  @Throttle(QUOTE_LIMIT)
  @ApiOperation({ summary: "What the shop will charge for this cart, and what has changed since the customer saw it" })
  @ApiOkResponse({ standardSchema: cartQuoteResponseSchema })
  @ApiConflictResponse({ description: "One or more lines cannot be made right now; `unavailable` lists them" })
  @ApiUnprocessableEntityResponse({ description: "The cart cannot be priced: `problems` says why, line by line. Or we do not deliver there: see `code`" })
  @ApiServiceUnavailableResponse({ description: "The delivery distance cannot be worked out right now. Offer pickup" })
  quote(
    @Body({ schema: cartQuoteRequestSchema }) request: CartQuoteRequest,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
  ): Promise<CartQuoteResponse> {
    // A quote is a read: nothing is written, and nothing is held for the caller.
    return this.pricing.quote(branch, request);
  }
}
