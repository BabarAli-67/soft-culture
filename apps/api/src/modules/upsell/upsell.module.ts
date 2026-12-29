import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { AdminUpsellController, PublicUpsellController } from "./upsell.controller.js";
import { UpsellService } from "./upsell.service.js";

@Module({
  imports: [AuthModule, RbacModule],
  controllers: [AdminUpsellController, PublicUpsellController],
  providers: [UpsellService],
  exports: [UpsellService],
})
export class UpsellModule {}
