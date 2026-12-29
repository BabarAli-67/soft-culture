import { forwardRef, Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { OrdersModule } from "../orders/orders.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { AdminRidersController } from "./admin-riders.controller.js";
import { RiderAuthController } from "./rider-auth.controller.js";
import { RiderController } from "./rider.controller.js";
import { RiderGuard } from "./rider.guard.js";
import { RiderSessionsService } from "./rider-sessions.service.js";
import { RidersService } from "./riders.service.js";

@Module({
  imports: [AuthModule, RbacModule, PaymentsModule, forwardRef(() => OrdersModule)],
  controllers: [AdminRidersController, RiderAuthController, RiderController],
  providers: [RidersService, RiderSessionsService, RiderGuard],
  exports: [RidersService],
})
export class RidersModule {}
