import { Module } from "@nestjs/common";
import { ShopModule } from "../shop/shop.module.js";
import { SlotsController } from "./slots.controller.js";
import { SlotsService } from "./slots.service.js";

@Module({
  imports: [ShopModule],
  controllers: [SlotsController],
  providers: [SlotsService],
  exports: [SlotsService],
})
export class SlotsModule {}
