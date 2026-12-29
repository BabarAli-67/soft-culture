import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { AdminCouponsController } from "./coupons.controller.js";
import { CouponsService } from "./coupons.service.js";

/** Discount codes: the panel's screen, and the rules pricing and placing both use. */
@Module({
  imports: [AuthModule, RbacModule, ShopModule],
  controllers: [AdminCouponsController],
  providers: [CouponsService],
  // Pricing works the discount out; orders claims the use.
  exports: [CouponsService],
})
export class CouponsModule {}
