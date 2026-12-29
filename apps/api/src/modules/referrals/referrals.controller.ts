import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Req, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { REFERRAL_REWARD_PAISA, referralCodeSchema, referralMeSchema } from "@sc/shared";
import type { Request } from "express";
import { z } from "zod";
import { CurrentCustomerId } from "../customer/current-customer.decorator.js";
import { CustomerGuard } from "../customer/customer.guard.js";
import { PrismaService } from "../../database/prisma.service.js";
import { ReferralsService } from "./referrals.service.js";

const applyBodySchema = z.object({ code: referralCodeSchema, deviceId: z.string().trim().max(128).optional() });

@Controller("referrals")
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService, private readonly prisma: PrismaService) {}

  @Get("me")
  @UseGuards(CustomerGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "The signed-in customer's referral code" })
  @ApiOkResponse({ standardSchema: referralMeSchema })
  async me(@CurrentCustomerId() customerId: string) {
    const code = await this.referrals.ensureCode(customerId);
    const rewardsPaid = await this.prisma.customer.count({
      where: { referredByCustomerId: customerId, referralRewardedAt: { not: null } },
    });
    return { code, rewardsPaid, rewardPerSidePaisa: REFERRAL_REWARD_PAISA };
  }

  @Post("apply")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(CustomerGuard)
  async apply(
    @CurrentCustomerId() customerId: string,
    @Body({ schema: applyBodySchema }) body: z.infer<typeof applyBodySchema>,
    @Req() request: Request,
  ) {
    const ip = request.ip ?? request.socket?.remoteAddress ?? undefined;
    await this.referrals.apply(customerId, body.code, { ...(ip ? { ip } : {}), ...(body.deviceId ? { deviceId: body.deviceId } : {}) });
  }
}
