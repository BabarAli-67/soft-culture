import { BadRequestException, Body, Controller, Get, Header, Param, Post, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  orderCodeSchema,
  riderAdvanceRequestSchema,
  riderAdvanceResponseSchema,
  riderLocationSchema,
  riderOrdersListSchema,
} from "@sc/shared";
import { z } from "zod";
import { OrdersService } from "../orders/orders.service.js";
import { CurrentRiderId } from "./current-rider.decorator.js";
import { RiderGuard } from "./rider.guard.js";
import { RidersService } from "./riders.service.js";

const codeParamSchema = z.object({ code: orderCodeSchema });

/** The rider's own phone screen. Guarded, so one rider never sees another's orders. */
@Controller("rider")
@UseGuards(RiderGuard)
export class RiderController {
  constructor(private readonly riders: RidersService, private readonly orders: OrdersService) {}

  @Get("orders")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "This rider's assigned deliveries" })
  @ApiOkResponse({ standardSchema: riderOrdersListSchema })
  async list(@CurrentRiderId() riderId: string) {
    const orders = await this.riders.ordersForRider(riderId);
    return { orders };
  }

  @Post("orders/:code/advance")
  @ApiOperation({ summary: "Mark the order out for delivery or delivered" })
  @ApiOkResponse({ standardSchema: riderAdvanceResponseSchema })
  async advance(
    @CurrentRiderId() riderId: string,
    @Param({ schema: codeParamSchema }) { code }: { code: string },
    @Body({ schema: riderAdvanceRequestSchema }) body: z.infer<typeof riderAdvanceRequestSchema>,
  ) {
    const order = await this.riders.getRiderOrder(riderId, code);
    if (body.to === "OUT_FOR_DELIVERY" && order.status !== "READY") {
      throw new BadRequestException("That order is not ready to go out yet.");
    }
    if (body.to === "DELIVERED" && order.status !== "OUT_FOR_DELIVERY") {
      throw new BadRequestException("Mark the order out first.");
    }
    if (body.to === "DELIVERED" && body.cashCollectedPaisa !== undefined && order.paymentMethod === "COD") {
      await this.riders.collectCashForRider(order.id);
    }
    const trigger = body.to === "OUT_FOR_DELIVERY" ? "delivery.assign" : "delivery.complete";
    const status = await this.orders.move(code, body.to, trigger);
    return { status };
  }

  @Post("location")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Ping the rider's phone position every 10s" })
  async ping(
    @CurrentRiderId() riderId: string,
    @Body({ schema: riderLocationSchema }) body: z.infer<typeof riderLocationSchema>,
  ) {
    await this.riders.pingLocation(riderId, body.orderCode, { lat: body.lat, lng: body.lng });
    return { ok: true as const };
  }
}
