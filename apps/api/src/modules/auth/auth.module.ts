import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { AdminOriginGuard } from "./admin-origin.guard.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { OtpController } from "./otp.controller.js";
import { StaffGuard } from "./staff.guard.js";
import { TokensService } from "./tokens.service.js";

@Module({
  imports: [AuditModule, PaymentsModule, RbacModule, ShopModule],
  controllers: [AuthController, OtpController],
  providers: [AdminOriginGuard, AuthService, TokensService, StaffGuard],
  // RbacModule and ShopModule come back out so that any module which uses
  // StaffGuard gets what the guard itself needs, without repeating the list.
  exports: [AdminOriginGuard, AuthService, TokensService, StaffGuard, RbacModule, ShopModule],
})
export class AuthModule {}
