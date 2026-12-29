import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { AdminCatalogueModule } from "../catalogue/admin/admin-catalogue.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { SettingsController } from "./settings.controller.js";
import { SettingsService } from "./settings.service.js";

/** The brand, the hours, the holidays, what the shop charges. */
@Module({
  imports: [AuditModule, AuthModule, RbacModule, ShopModule, AdminCatalogueModule],
  controllers: [SettingsController],
  providers: [SettingsService],
  // Orders read the snapshot at placement.
  exports: [SettingsService],
})
export class SettingsModule {}
