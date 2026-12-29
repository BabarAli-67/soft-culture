import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from "@nestjs/common";
import { MOST_IMAGE_BYTES } from "@sc/shared";
import { raw } from "express";
import { AuditModule } from "../../audit/audit.module.js";
import { AuthModule } from "../../auth/auth.module.js";
import { RbacModule } from "../../rbac/rbac.module.js";
import { ShopModule } from "../../shop/shop.module.js";
import { CatalogueEvents } from "../catalogue.events.js";
import { AdminCatalogueController } from "./admin-catalogue.controller.js";
import { AdminCatalogueService } from "./admin-catalogue.service.js";
import { RecipesController } from "./recipes.controller.js";
import { RecipesService } from "./recipes.service.js";
import { StorageService } from "./storage.service.js";
import { StorefrontService } from "./storefront.service.js";
import { UploadLinksController, UploadsController } from "./uploads.controller.js";

/**
 * The menu as the shop edits it. Imported by CatalogueModule, which
 * owns the public menu and the event these screens raise.
 */
@Module({
  imports: [AuditModule, AuthModule, RbacModule, ShopModule],
  controllers: [AdminCatalogueController, RecipesController, UploadLinksController, UploadsController],
  providers: [AdminCatalogueService, CatalogueEvents, RecipesService, StorageService, StorefrontService],
  exports: [CatalogueEvents, StorefrontService],
})
export class AdminCatalogueModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // The photo arrives as bytes, not JSON. 2 MB is the most that is even read
    // in, so a huge file is dropped at the door rather than held in memory.
    consumer
      .apply(raw({ type: () => true, limit: MOST_IMAGE_BYTES }))
      .forRoutes({ path: "admin/catalogue/uploads/:ticket", method: RequestMethod.PUT });
  }
}
