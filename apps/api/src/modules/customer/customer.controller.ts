import { Body, Controller, Delete, Get, Header, Param, Post, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiUnauthorizedResponse } from "@nestjs/swagger";
import {
  type CustomerAddress,
  type CustomerAddressesList,
  customerAddressesListSchema,
  type CustomerAddressWrite,
  customerAddressWriteSchema,
  type CustomerOrdersList,
  customerOrdersListSchema,
  idSchema,
  type LoyaltyBalance,
  loyaltyBalanceSchema,
  orderCodeSchema,
  type ReorderPlan,
  reorderPlanSchema,
} from "@sc/shared";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { PrismaService } from "../../database/prisma.service.js";
import { z } from "zod";
import { CurrentCustomerId } from "./current-customer.decorator.js";
import { CustomerGuard } from "./customer.guard.js";
import { CustomerService } from "./customer.service.js";

const idParamSchema = z.object({ id: idSchema });
const codeParamSchema = z.object({ code: orderCodeSchema });

void ({} as CustomerAddress);

/**
 * My Account: past orders, saved addresses, order again. The CustomerGuard
 * puts the signed-in customer's id on the request; each handler acts on that
 * id and nothing else, so one customer never sees another's rows.
 */
@Controller("me")
@UseGuards(CustomerGuard)
@ApiUnauthorizedResponse({ description: "No sign-in cookie, or it has run out" })
export class CustomerController {
  constructor(
    private readonly customers: CustomerService,
    private readonly loyalty: LoyaltyService,
    private readonly prisma: PrismaService,
  ) {}

  @Get("loyalty")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "The customer's stamps balance" })
  @ApiOkResponse({ standardSchema: loyaltyBalanceSchema })
  async loyaltyBalance(@CurrentCustomerId() customerId: string): Promise<LoyaltyBalance> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { branchId: true },
    });
    const branchId = customer?.branchId;
    const settings = branchId
      ? await this.prisma.shopSettings.findUnique({
          where: { branchId },
          select: { stampsPerReward: true, loyaltyRewardPaisa: true },
        })
      : null;
    return {
      stamps: await this.loyalty.balanceFor(customerId),
      stampsPerReward: settings?.stampsPerReward ?? 10,
      rewardValuePaisa: Number(settings?.loyaltyRewardPaisa ?? 0n),
    };
  }

  @Get("orders")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "The signed-in customer's past orders" })
  @ApiOkResponse({ standardSchema: customerOrdersListSchema })
  async orders(@CurrentCustomerId() customerId: string): Promise<CustomerOrdersList> {
    return this.customers.orders(customerId);
  }

  @Get("orders/:code/reorder")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Rebuild the cart from an old order, at today's prices" })
  @ApiOkResponse({ standardSchema: reorderPlanSchema })
  async reorder(
    @CurrentCustomerId() customerId: string,
    @Param({ schema: codeParamSchema }) { code }: { code: string },
  ): Promise<ReorderPlan> {
    return this.customers.reorder(customerId, code);
  }

  @Get("addresses")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Addresses the customer has saved" })
  @ApiOkResponse({ standardSchema: customerAddressesListSchema })
  async addresses(@CurrentCustomerId() customerId: string): Promise<CustomerAddressesList> {
    return this.customers.addresses(customerId);
  }

  @Post("addresses")
  @ApiOperation({ summary: "Save an address for next time" })
  @ApiOkResponse({ standardSchema: customerAddressesListSchema })
  async add(
    @CurrentCustomerId() customerId: string,
    @Body({ schema: customerAddressWriteSchema }) body: CustomerAddressWrite,
  ): Promise<CustomerAddressesList> {
    return this.customers.addAddress(customerId, body);
  }

  @Delete("addresses/:id")
  @ApiOperation({ summary: "Take a saved address off the list" })
  @ApiOkResponse({ standardSchema: customerAddressesListSchema })
  async remove(
    @CurrentCustomerId() customerId: string,
    @Param({ schema: idParamSchema }) { id }: { id: string },
  ): Promise<CustomerAddressesList> {
    return this.customers.removeAddress(customerId, id);
  }
}
