import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  adminGiftCardsListSchema,
  giftCardBalanceRequestSchema,
  giftCardBalanceResponseSchema,
  giftCardBuyRequestSchema,
  giftCardBuyResponseSchema,
} from "@sc/shared";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { GiftCardsService } from "./gift-cards.service.js";

/** PIN attempts are cheap, so three a minute per caller on top of the per-card
 *  lockout after five wrong tries. */
const PIN_LIMIT = { default: { ttl: 60_000, limit: 10 } };

@Controller("gift-cards")
export class PublicGiftCardsController {
  constructor(private readonly cards: GiftCardsService) {}

  @Post("buy")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Buy a gift card" })
  @ApiOkResponse({ standardSchema: giftCardBuyResponseSchema })
  async buy(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: giftCardBuyRequestSchema }) body: z.infer<typeof giftCardBuyRequestSchema>,
  ) {
    const branchId = await this.cards.branchId(branch);
    const result = await this.cards.buy(branchId, {
      amountPaisa: body.amountPaisa,
      recipientPhone: body.recipientPhone,
    });
    return { code: result.code, pin: result.pin, expiresAt: result.expiresAt.toISOString() };
  }

  @Post("balance")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(PIN_LIMIT)
  @ApiOperation({ summary: "Check a gift card's balance" })
  @ApiOkResponse({ standardSchema: giftCardBalanceResponseSchema })
  async balance(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: giftCardBalanceRequestSchema }) body: z.infer<typeof giftCardBalanceRequestSchema>,
  ) {
    return this.cards.balance(await this.cards.branchId(branch), body.code, body.pin);
  }
}

@Controller("admin/gift-cards")
@UseGuards(StaffGuard)
export class AdminGiftCardsController {
  constructor(private readonly cards: GiftCardsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOkResponse({ standardSchema: adminGiftCardsListSchema })
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const cards = await this.cards.listForAdmin(await this.cards.branchId(branch));
    return { cards };
  }
}
