import { Module } from "@nestjs/common";
import { ShopModule } from "../shop/shop.module.js";
import { AuditService } from "./audit.service.js";

@Module({ imports: [ShopModule], providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
