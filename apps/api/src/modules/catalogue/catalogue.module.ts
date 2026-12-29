import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module.js";
import { AdminCatalogueModule } from "./admin/admin-catalogue.module.js";
import { CatalogueController } from "./catalogue.controller.js";
import { CatalogueService } from "./catalogue.service.js";

/**
 * The menu the shop website reads, and the screens the shop edits it with.
 * "catalogue.changed" is raised in the admin half and refreshes the website.
 */
@Module({
  imports: [AdminCatalogueModule, InventoryModule],
  controllers: [CatalogueController],
  providers: [CatalogueService],
  exports: [AdminCatalogueModule],
})
export class CatalogueModule {}
