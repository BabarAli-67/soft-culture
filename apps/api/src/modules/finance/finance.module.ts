import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { FinanceController } from "./finance.controller.js";
import { FinanceJob } from "./finance.job.js";
import { FinanceService } from "./finance.service.js";

/** The money side: the till, the payment companies' files, the bills, the profit. */
@Module({
  imports: [AuditModule, AuthModule, RbacModule, ShopModule],
  controllers: [FinanceController],
  providers: [FinanceService, FinanceJob],
  exports: [FinanceService],
})
export class FinanceModule {}
