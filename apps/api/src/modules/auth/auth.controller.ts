import { Body, Controller, Get, Header, HttpCode, HttpStatus, Ip, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTooManyRequestsResponse, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type AdminLoginRequest,
  adminLoginRequestSchema,
  type AdminLoginResponse,
  adminLoginResponseSchema,
  type AdminMeResponse,
  adminMeResponseSchema,
} from "@sc/shared";
import type { Request, Response } from "express";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { RbacService } from "../rbac/rbac.service.js";
import { AdminOriginGuard } from "./admin-origin.guard.js";
import { AuthService, type SignedIn } from "./auth.service.js";
import { NotSignedInException } from "./auth.problems.js";
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from "./cookies.js";
import { CurrentStaff } from "./current-staff.decorator.js";
import { StaffGuard } from "./staff.guard.js";
import type { AccessClaims } from "./tokens.service.js";

/** Guessing passwords is slow work; this makes it slower. Per caller. */
const LOGIN_LIMIT = { default: { ttl: 60_000, limit: 10 } };
const REFRESH_LIMIT = { default: { ttl: 60_000, limit: 30 } };

@Controller("admin/auth")
@UseGuards(AdminOriginGuard)
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly rbac: RbacService,
  ) {}

  @Post("login")
  @Header("Cache-Control", "no-store")
  @HttpCode(HttpStatus.OK)
  @Throttle(LOGIN_LIMIT)
  @ApiOperation({ summary: "Sign a member of staff in. The refresh pass comes back as a cookie" })
  @ApiOkResponse({ standardSchema: adminLoginResponseSchema })
  @ApiUnauthorizedResponse({ description: "`code` is SIGN_IN_FAILED, whatever went wrong" })
  @ApiTooManyRequestsResponse({ description: "Ten tries a minute per caller" })
  async login(
    @Body({ schema: adminLoginRequestSchema }) { email, password }: AdminLoginRequest,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AdminLoginResponse> {
    return this.answer(await this.auth.login(email, password, ip || null), response);
  }

  @Post("refresh")
  @Header("Cache-Control", "no-store")
  @HttpCode(HttpStatus.OK)
  @Throttle(REFRESH_LIMIT)
  @ApiOperation({ summary: "Swap the refresh cookie for a new access pass and a new cookie" })
  @ApiOkResponse({ standardSchema: adminLoginResponseSchema })
  @ApiUnauthorizedResponse({ description: "`code` is SESSION_ENDED: missing, run out, or used twice" })
  async refresh(@Req() request: Request, @Ip() ip: string, @Res({ passthrough: true }) response: Response): Promise<AdminLoginResponse> {
    try {
      return this.answer(await this.auth.refresh(readRefreshCookie(request), ip || null), response);
    } catch (error) {
      clearRefreshCookie(response, this.auth.production);
      throw error;
    }
  }

  @Post("logout")
  @Header("Cache-Control", "no-store")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "End this sign-in. Always succeeds" })
  async logout(@Req() request: Request, @Ip() ip: string, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.auth.logout(readRefreshCookie(request), null, ip || null);
    clearRefreshCookie(response, this.auth.production);
  }

  @Get("me")
  @Header("Cache-Control", "no-store")
  @UseGuards(StaffGuard)
  @RequirePermission("account.view")
  @ApiOperation({ summary: "Who is signed in, and what they may do" })
  @ApiOkResponse({ standardSchema: adminMeResponseSchema })
  @ApiUnauthorizedResponse({ description: "`code` is NOT_SIGNED_IN" })
  @ApiForbiddenResponse({ description: "`code` is NOT_ALLOWED or WRONG_ORIGIN" })
  async me(@CurrentStaff() staff: AccessClaims): Promise<AdminMeResponse> {
    const who = await this.rbac.staffNow(staff.userId);
    if (!who || !who.isActive) throw new NotSignedInException();
    return { user: this.auth.describe(who) };
  }

  private answer({ refreshToken, ...body }: SignedIn, response: Response): AdminLoginResponse {
    setRefreshCookie(response, refreshToken, this.auth.production);
    return body;
  }
}
