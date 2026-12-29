import { Module } from "@nestjs/common";
import { LoyaltyService } from "./loyalty.service.js";

/** The stamps ledger from . Called from orders when a status changes. */
@Module({
  providers: [LoyaltyService],
  exports: [LoyaltyService],
})
export class LoyaltyModule {}
