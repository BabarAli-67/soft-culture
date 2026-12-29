import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { OrderEventsModule } from "../orders/order.events.js";
import { OrdersModule } from "../orders/orders.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { KdsController } from "./kds.controller.js";
import { KdsService } from "./kds.service.js";

@Module({
  imports: [AuditModule, AuthModule, OrderEventsModule, OrdersModule, RbacModule, ShopModule],
  controllers: [KdsController],
  providers: [KdsService],
})
export class KdsModule {}
