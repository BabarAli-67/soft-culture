import { Module } from "@nestjs/common";
import { DeliveryModule } from "../delivery/delivery.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { PricingModule } from "../pricing/pricing.module.js";
import { RealtimeModule } from "../realtime/realtime.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { OrderEventsModule } from "./order.events.js";
import { OrdersController } from "./orders.controller.js";
import { OrdersService } from "./orders.service.js";

@Module({
  imports: [DeliveryModule, OrderEventsModule, PaymentsModule, PricingModule, RealtimeModule, ShopModule],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
