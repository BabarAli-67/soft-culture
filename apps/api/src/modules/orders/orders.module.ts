import { Module } from "@nestjs/common";
import { CouponsModule } from "../coupons/coupons.module.js";
import { CustomerModule } from "../customer/customer.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { DeliveryModule } from "../delivery/delivery.module.js";
import { InventoryModule } from "../inventory/inventory.module.js";
import { GiftCardsModule } from "../gift-cards/gift-cards.module.js";
import { LoyaltyModule } from "../loyalty/loyalty.module.js";
import { ReferralsModule } from "../referrals/referrals.module.js";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { PricingModule } from "../pricing/pricing.module.js";
import { RealtimeModule } from "../realtime/realtime.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { SlotsModule } from "../slots/slots.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { AdminOrdersController } from "./admin/admin-orders.controller.js";
import { AdminOrdersService } from "./admin/admin-orders.service.js";
import { OrderEventsModule } from "./order.events.js";
import { OrdersController } from "./orders.controller.js";
import { OrdersService } from "./orders.service.js";

@Module({
  imports: [
    CouponsModule, CustomerModule, AuditModule, AuthModule, DeliveryModule, GiftCardsModule, InventoryModule,
    LoyaltyModule, OrderEventsModule, PaymentsModule, PricingModule, RbacModule, RealtimeModule, ReferralsModule,
    ShopModule, SlotsModule, SubscriptionsModule,
  ],
  controllers: [OrdersController, AdminOrdersController],
  providers: [OrdersService, AdminOrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
