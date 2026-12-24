import { Module } from "@nestjs/common";
import { DeliveryModule } from "../delivery/delivery.module.js";
import { PricingController } from "./pricing.controller.js";
import { PricingService } from "./pricing.service.js";

/** Server-authoritative prices, delivery included. */
@Module({
  imports: [DeliveryModule],
  controllers: [PricingController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
