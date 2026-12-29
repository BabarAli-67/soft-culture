import { Body, Controller, Get, Header, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type CouponActive,
  type CouponList,
  type CouponWrite,
  couponActiveSchema,
  couponListSchema,
  couponWriteSchema,
  idSchema,
  type RedemptionList,
  redemptionListSchema,
} from "@sc/shared";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { CouponsService } from "./coupons.service.js";

type Branch = { branch: string };
const idParamSchema = z.object({ id: idSchema });

/** The Coupons screen. Managers and up, per the blueprint matrix. */
@Controller("admin/coupons")
@UseGuards(StaffGuard)
export class AdminCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("coupons.view")
  @ApiOperation({ summary: "Every discount code, in use or not" })
  @ApiOkResponse({ standardSchema: couponListSchema })
  async list(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<CouponList> {
    return this.coupons.list(await this.coupons.branchId(branch));
  }

  @Post()
  @RequirePermission("coupons.manage")
  @ApiOperation({ summary: "Add a discount code" })
  @ApiOkResponse({ standardSchema: couponListSchema })
  async add(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: couponWriteSchema }) body: CouponWrite,
  ): Promise<CouponList> {
    return this.coupons.add(await this.coupons.branchId(branch), body);
  }

  @Put(":id/active")
  @RequirePermission("coupons.manage")
  @ApiOperation({ summary: "Switch a code on or off" })
  @ApiOkResponse({ standardSchema: couponListSchema })
  async setActive(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: couponActiveSchema }) body: CouponActive,
  ): Promise<CouponList> {
    return this.coupons.setActive(await this.coupons.branchId(branch), id, body.isActive);
  }

  @Get(":id/uses")
  @Header("Cache-Control", "no-store")
  @RequirePermission("coupons.view")
  @ApiOperation({ summary: "Who used a code, and for how much" })
  @ApiOkResponse({ standardSchema: redemptionListSchema })
  async uses(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
  ): Promise<RedemptionList> {
    return this.coupons.redemptions(await this.coupons.branchId(branch), id);
  }
}
