import { Module } from "@nestjs/common";
import { Clock } from "./clock.js";
import { ShopController } from "./shop.controller.js";
import { ShopService } from "./shop.service.js";

@Module({ controllers: [ShopController], providers: [ShopService, Clock], exports: [ShopService, Clock] })
export class ShopModule {}
