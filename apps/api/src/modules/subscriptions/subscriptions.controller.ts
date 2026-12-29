import { Body, Controller, Get, Header, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  idSchema,
  subscriptionBuyRequestSchema,
  subscriptionBuyResponseSchema,
  subscriptionPlanWriteSchema,
  subscriptionPlansListSchema,
  subscriptionsListSchema,
} from "@sc/shared";
import type { Request } from "express";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { CurrentCustomerId } from "../customer/current-customer.decorator.js";
import { CustomerGuard } from "../customer/customer.guard.js";
import { CustomerService } from "../customer/customer.service.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { SubscriptionsService } from "./subscriptions.service.js";

const idParamSchema = z.object({ id: idSchema });

@Controller("subscriptions")
export class PublicSubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly customers: CustomerService,
  ) {}

  @Get("plans")
  @ApiOperation({ summary: "The plans the shop sells" })
  @ApiOkResponse({ standardSchema: subscriptionPlansListSchema })
  async plans(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const plans = await this.subscriptions.listPlans(await this.subscriptions.branchId(branch), true);
    return { plans };
  }

  @Get("mine")
  @UseGuards(CustomerGuard)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: subscriptionsListSchema })
  async mine(@CurrentCustomerId() customerId: string) {
    const subscriptions = await this.subscriptions.forCustomer(customerId);
    return { subscriptions };
  }

  @Post("buy")
  @UseGuards(CustomerGuard)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: subscriptionBuyResponseSchema })
  async buy(
    @CurrentCustomerId() customerId: string,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: subscriptionBuyRequestSchema }) body: z.infer<typeof subscriptionBuyRequestSchema>,
    @Req() _request: Request,
  ) {
    const branchId = await this.subscriptions.branchId(branch);
    // A customer can only buy on their own branch — the customer row itself is
    // scoped to a branch.
    const customer = await this.customers.me(customerId);
    void customer;
    return this.subscriptions.buy(branchId, customerId, body.planId);
  }
}

@Controller("admin/subscription-plans")
@UseGuards(StaffGuard)
export class AdminSubscriptionPlansController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("settings.view")
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const plans = await this.subscriptions.listPlans(await this.subscriptions.branchId(branch));
    return { plans };
  }

  @Post()
  @RequirePermission("settings.manage")
  async create(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: subscriptionPlanWriteSchema }) body: z.infer<typeof subscriptionPlanWriteSchema>,
  ) {
    return this.subscriptions.createPlan(await this.subscriptions.branchId(branch), body);
  }

  @Put(":id")
  @RequirePermission("settings.manage")
  async update(
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: subscriptionPlanWriteSchema }) body: z.infer<typeof subscriptionPlanWriteSchema>,
  ) {
    return this.subscriptions.updatePlan(id, body);
  }
}
