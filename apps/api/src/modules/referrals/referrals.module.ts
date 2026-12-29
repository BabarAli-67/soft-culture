import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { CustomerModule } from "../customer/customer.module.js";
import { GiftCardsModule } from "../gift-cards/gift-cards.module.js";
import { ReferralsController } from "./referrals.controller.js";
import { ReferralsService } from "./referrals.service.js";

@Module({
  imports: [AuthModule, CustomerModule, GiftCardsModule],
  controllers: [ReferralsController],
  providers: [ReferralsService],
  exports: [ReferralsService],
})
export class ReferralsModule {}
