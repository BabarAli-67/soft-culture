import { Module } from "@nestjs/common";
import { CouponsModule } from "../coupons/coupons.module.js";
import { DeliveryModule } from "../delivery/delivery.module.js";
import { GiftCardsModule } from "../gift-cards/gift-cards.module.js";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module.js";
import { PricingController } from "./pricing.controller.js";
import { PricingService } from "./pricing.service.js";

/** Server-authoritative prices, delivery included. */
@Module({
  imports: [CouponsModule, DeliveryModule, GiftCardsModule, SubscriptionsModule],
  controllers: [PricingController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
