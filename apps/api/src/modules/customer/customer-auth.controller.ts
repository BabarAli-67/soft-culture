import { Body, Controller, Header, HttpCode, HttpStatus, Inject, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTooManyRequestsResponse, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type CustomerMe,
  customerMeSchema,
  type CustomerStartRequest,
  customerStartRequestSchema,
  type CustomerStartResponse,
  customerStartResponseSchema,
  type CustomerVerifyRequest,
  customerVerifyRequestSchema,
} from "@sc/shared";
import type { Request, Response } from "express";
import { ENV, type Env } from "../../config/env.js";
import { PhoneCodesService } from "../payments/phone-codes.service.js";
import { branchQuerySchema } from "../shop/branch.js";
import { clearCustomerCookie, readCustomerCookie, setCustomerCookie } from "./customer-cookie.js";
import { CustomerGuard } from "./customer.guard.js";
import { CustomerService } from "./customer.service.js";
import { CustomerSessionsService } from "./customer-sessions.service.js";

/** Sending a code is cheap to ask for but costs an SMS, so the caller is held back. */
const SEND_LIMIT = { default: { ttl: 60_000, limit: 3 } };
/** Guessing six digits is cheap, so three a minute from this caller, on top of the three tries per code. */
const VERIFY_LIMIT = { default: { ttl: 60_000, limit: 10 } };

type Branch = { branch: string };

/**
 * Sign-in for the shop. A phone is given a six-digit code; proving the code
 * creates a session and sets the cookie. Signing out takes the row away.
 *
 * Guests never touch this: ordering without signing in still works, and
 * signing in is for the benefits (past orders, saved addresses, order again).
 */
@Controller("customer/auth")
export class CustomerAuthController {
  constructor(
    private readonly codes: PhoneCodesService,
    private readonly sessions: CustomerSessionsService,
    private readonly customers: CustomerService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post("start")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(SEND_LIMIT)
  @ApiOperation({ summary: "Send a six-digit code to this phone" })
  @ApiOkResponse({ standardSchema: customerStartResponseSchema })
  @ApiTooManyRequestsResponse({ description: "Three a minute per caller; three in ten minutes per phone" })
  async start(@Body({ schema: customerStartRequestSchema }) { phone }: CustomerStartRequest): Promise<CustomerStartResponse> {
    return this.codes.sendDirect(phone);
  }

  @Post("verify")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(VERIFY_LIMIT)
  @ApiOperation({ summary: "Prove the code and sign in" })
  @ApiOkResponse({ standardSchema: customerMeSchema })
  @ApiUnprocessableEntityResponse({ description: "`code` is PHONE_CODE_WRONG: wrong, too old, or out of tries" })
  async verify(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: customerVerifyRequestSchema }) { phone, code, name }: CustomerVerifyRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CustomerMe> {
    // The check runs on its own: the order path's `consume` is not called, so a
    // sign-in and an order can both read the same code before it is used up.
    await this.codes.check(phone, code);

    const branchId = await this.customers.branchId(branch);
    const { id } = await this.customers.upsert(branchId, phone, name);
    const token = await this.sessions.sign(id);
    setCustomerCookie(response, token, this.env.NODE_ENV === "production");
    return this.customers.me(id);
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Sign out, from this device only" })
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.sessions.forget(readCustomerCookie(request));
    clearCustomerCookie(response, this.env.NODE_ENV === "production");
  }

  @Post("me")
  @UseGuards(CustomerGuard)
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "The signed-in customer" })
  @ApiOkResponse({ standardSchema: customerMeSchema })
  async me(@Req() request: Request & { customerId?: string }): Promise<CustomerMe> {
    return this.customers.me(request.customerId ?? "");
  }
}
