import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { AdminGiftCardsController, PublicGiftCardsController } from "./gift-cards.controller.js";
import { GiftCardsService } from "./gift-cards.service.js";

@Module({
  imports: [AuthModule, RbacModule, ShopModule],
  controllers: [PublicGiftCardsController, AdminGiftCardsController],
  providers: [GiftCardsService],
  exports: [GiftCardsService],
})
export class GiftCardsModule {}
