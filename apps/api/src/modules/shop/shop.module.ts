import { Module } from "@nestjs/common";
import { BusyService } from "./busy.service.js";
import { Clock } from "./clock.js";
import { ShopController } from "./shop.controller.js";
import { ShopService } from "./shop.service.js";

@Module({ controllers: [ShopController], providers: [ShopService, BusyService, Clock], exports: [ShopService, BusyService, Clock] })
export class ShopModule {}
