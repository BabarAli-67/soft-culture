import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { RbacService } from "./rbac.service.js";
import { StaffService } from "./staff.service.js";

@Module({ imports: [AuditModule, ShopModule], providers: [RbacService, StaffService], exports: [RbacService, StaffService] })
export class RbacModule {}
