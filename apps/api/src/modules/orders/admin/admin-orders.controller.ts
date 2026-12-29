import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Ip, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiConflictResponse, ApiForbiddenResponse, ApiHeader, ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type AdminOrderDetail,
  adminOrderDetailSchema,
  adminOrderListQuerySchema,
  type AdminOrderListResponse,
  adminOrderListResponseSchema,
  type AdminOrderOverrideRequest,
  adminOrderOverrideRequestSchema,
  type AdminOrderReasonRequest,
  adminOrderReasonRequestSchema,
  type AdminOrderRiderRequest,
  adminOrderRiderRequestSchema,
  type AdminOrderStatusRequest,
  adminOrderStatusRequestSchema,
  orderCodeSchema,
} from "@sc/shared";
import { z } from "zod";
import { CurrentStaff } from "../../auth/current-staff.decorator.js";
import { StaffGuard } from "../../auth/staff.guard.js";
import type { AccessClaims } from "../../auth/tokens.service.js";
import { RequirePermission } from "../../rbac/permission.decorator.js";
import { type BranchQuery, branchQuerySchema } from "../../shop/branch.js";
import { AdminOrdersService } from "./admin-orders.service.js";
import { VersionRequiredException } from "./admin-orders.problems.js";

const codeParamSchema = z.object({ code: orderCodeSchema });
const listQuerySchema = adminOrderListQuerySchema.extend(branchQuerySchema.shape);

/**
 * The staff orders screen. Every route needs a signed-in member of staff whose
 * role carries the right named on it, and every change needs the version the
 * screen was showing, so two people cannot quietly overwrite each other.
 */
@Controller("admin/orders")
@UseGuards(StaffGuard)
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.view")
  @ApiOperation({ summary: "One page of orders, newest first" })
  @ApiOkResponse({ standardSchema: adminOrderListResponseSchema })
  list(@Query({ schema: listQuerySchema }) query: z.infer<typeof listQuerySchema>): Promise<AdminOrderListResponse> {
    const { branch, ...rest } = query;
    return this.orders.list(branch, rest);
  }

  @Get(":code")
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.view")
  @ApiOperation({ summary: "One order in full: lines, customer, payments and history" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  detail(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
  ): Promise<AdminOrderDetail> {
    return this.orders.detail(branch, code);
  }

  @Post(":code/accept")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("kds.advance")
  @ApiOperation({ summary: "Take a newly placed order on, so the kitchen can start" })
  @ApiHeader({ name: "If-Match", required: true, description: "The version of the order the screen is showing" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  @ApiConflictResponse({ description: "Somebody else changed it first; the fresh order comes back with the refusal" })
  accept(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Headers("if-match") ifMatch: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.accept(branch, code, staff, version(ifMatch), ip);
  }

  @Post(":code/status")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.update_status")
  @ApiOperation({ summary: "Move the order on. The right the move itself needs is checked as well" })
  @ApiHeader({ name: "If-Match", required: true, description: "The version of the order the screen is showing" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  @ApiForbiddenResponse({ description: "This role may not make that particular move" })
  advance(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Body({ schema: adminOrderStatusRequestSchema }) body: AdminOrderStatusRequest,
    @Headers("if-match") ifMatch: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.advance(branch, code, body.to, staff, version(ifMatch), ip);
  }

  @Post(":code/override")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.override_status")
  @ApiOperation({ summary: "Jump the order to another status, with a written reason" })
  @ApiHeader({ name: "If-Match", required: true, description: "The version of the order the screen is showing" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  override(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Body({ schema: adminOrderOverrideRequestSchema }) body: AdminOrderOverrideRequest,
    @Headers("if-match") ifMatch: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.override(branch, code, body.to, body.reason, staff, version(ifMatch), ip);
  }

  @Post(":code/rider")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("delivery.assign")
  @ApiOperation({ summary: "Give a delivery to a rider. A ready order goes out at the same time" })
  @ApiHeader({ name: "If-Match", required: true, description: "The version of the order the screen is showing" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  rider(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Body({ schema: adminOrderRiderRequestSchema }) body: AdminOrderRiderRequest,
    @Headers("if-match") ifMatch: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.assignRider(branch, code, body.riderName, staff, version(ifMatch), ip);
  }

  @Post(":code/cancel")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.cancel")
  @ApiOperation({ summary: "Cancel the order, with a written reason" })
  @ApiHeader({ name: "If-Match", required: true, description: "The version of the order the screen is showing" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  cancel(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Body({ schema: adminOrderReasonRequestSchema }) body: AdminOrderReasonRequest,
    @Headers("if-match") ifMatch: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.cancel(branch, code, body.reason, staff, version(ifMatch), ip);
  }

  @Post(":code/refund")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.refund")
  @ApiOperation({ summary: "Refund the order in full, with a written reason" })
  @ApiHeader({ name: "If-Match", required: true, description: "The version of the order the screen is showing" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  refund(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Body({ schema: adminOrderReasonRequestSchema }) body: AdminOrderReasonRequest,
    @Headers("if-match") ifMatch: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.refund(branch, code, body.reason, staff, version(ifMatch), ip);
  }

  @Post(":code/cash-collected")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.collect_cod")
  @ApiOperation({ summary: "Say the cash is in hand" })
  @ApiHeader({ name: "If-Match", required: true, description: "The version of the order the screen is showing" })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  cash(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Headers("if-match") ifMatch: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.collectCash(branch, code, staff, version(ifMatch), ip);
  }

  @Post(":code/receipt")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("orders.update_status")
  @ApiOperation({ summary: "Ask for the receipt to go out again. Logged now, actually sent from " })
  @ApiOkResponse({ standardSchema: adminOrderDetailSchema })
  receipt(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminOrderDetail> {
    return this.orders.resendReceipt(branch, code, staff, ip);
  }
}

/** Reads If-Match. A weak or quoted tag is accepted: the number inside is what matters. */
function version(header: string | undefined): number {
  const digits = (header ?? "").replace(/^W\//, "").replace(/"/g, "").trim();
  const parsed = Number(digits);
  if (digits === "" || !Number.isInteger(parsed) || parsed < 1) throw new VersionRequiredException();
  return parsed;
}
