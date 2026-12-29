import { BadRequestException, Body, Controller, Header, HttpCode, HttpStatus, Inject, Post, Query, Req, Res, UnauthorizedException } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type RiderMe,
  riderMeSchema,
  riderStartRequestSchema,
  type RiderStartResponse,
  riderStartResponseSchema,
  riderVerifyRequestSchema,
} from "@sc/shared";
import type { Request, Response } from "express";
import { ENV, type Env } from "../../config/env.js";
import { PhoneCodesService } from "../payments/phone-codes.service.js";
import { branchQuerySchema } from "../shop/branch.js";
import { RidersService } from "./riders.service.js";
import { clearRiderCookie, readRiderCookie, setRiderCookie } from "./rider-cookie.js";
import { RiderSessionsService } from "./rider-sessions.service.js";

const SEND_LIMIT = { default: { ttl: 60_000, limit: 3 } };
const VERIFY_LIMIT = { default: { ttl: 60_000, limit: 10 } };

@Controller("rider/auth")
export class RiderAuthController {
  constructor(
    private readonly codes: PhoneCodesService,
    private readonly sessions: RiderSessionsService,
    private readonly riders: RidersService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post("start")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(SEND_LIMIT)
  @ApiOperation({ summary: "Send a six-digit code to this rider's phone" })
  @ApiOkResponse({ standardSchema: riderStartResponseSchema })
  async start(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: riderStartRequestSchema }) { phone }: { phone: string },
  ): Promise<RiderStartResponse> {
    const branchId = await this.riders.branchId(branch);
    const rider = await this.riders.findByPhone(branchId, phone);
    if (!rider || !rider.active) throw new UnauthorizedException("No rider is set up on this phone.");
    return this.codes.sendDirect(phone);
  }

  @Post("verify")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(VERIFY_LIMIT)
  @ApiOperation({ summary: "Prove the code and sign in a rider" })
  @ApiOkResponse({ standardSchema: riderMeSchema })
  async verify(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: riderVerifyRequestSchema }) { phone, code }: { phone: string; code: string },
    @Res({ passthrough: true }) response: Response,
  ): Promise<RiderMe> {
    await this.codes.check(phone, code);
    const branchId = await this.riders.branchId(branch);
    const rider = await this.riders.findByPhone(branchId, phone);
    if (!rider || !rider.active) throw new BadRequestException("No rider is set up on this phone.");
    const token = await this.sessions.sign(rider.id);
    setRiderCookie(response, token, this.env.NODE_ENV === "production");
    return { riderId: rider.id, name: rider.name, phoneE164: rider.phoneE164 };
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header("Cache-Control", "no-store")
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.sessions.forget(readRiderCookie(request));
    clearRiderCookie(response, this.env.NODE_ENV === "production");
  }
}
