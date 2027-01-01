import { Module } from "@nestjs/common";
import { LoyaltyModule } from "../loyalty/loyalty.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { CustomerAuthController } from "./customer-auth.controller.js";
import { CustomerController } from "./customer.controller.js";
import { CustomerGuard } from "./customer.guard.js";
import { CustomerService } from "./customer.service.js";
import { CustomerSessionsService } from "./customer-sessions.service.js";
import { ReorderLinkController } from "./reorder-link.controller.js";
import { ReorderTokens } from "./reorder-token.js";

/** Customer accounts: sign-in, past orders, saved addresses, order again. */
@Module({
  imports: [LoyaltyModule, PaymentsModule, ShopModule],
  controllers: [CustomerAuthController, CustomerController, ReorderLinkController],
  providers: [CustomerService, CustomerSessionsService, CustomerGuard, ReorderTokens],
  exports: [ReorderTokens, CustomerGuard, CustomerSessionsService, CustomerService],
})
export class CustomerModule {}
