import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { AdminCatalogueModule } from "../catalogue/admin/admin-catalogue.module.js";
import { OrderEventsModule } from "../orders/order.events.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { AvailabilityService } from "./availability.service.js";
import { DeductionService } from "./deduction.service.js";
import { InventoryController } from "./inventory.controller.js";
import { InventoryService } from "./inventory.service.js";
import { RecipeReader } from "./recipe-reader.service.js";
import { StockJob } from "./stock.job.js";
import { StockService } from "./stock.service.js";

/**
 * The store room: the ledger, the background job that moves stock as
 * orders go through, the warnings, and the screens' own routes.
 */
@Module({
  imports: [AuditModule, AuthModule, RbacModule, ShopModule, OrderEventsModule, AdminCatalogueModule],
  controllers: [InventoryController],
  providers: [StockService, RecipeReader, DeductionService, AvailabilityService, InventoryService, StockJob],
  // Orders need the reader at placement; the menu needs to know what is sold out.
  exports: [StockService, RecipeReader, DeductionService, AvailabilityService],
})
export class InventoryModule {}
