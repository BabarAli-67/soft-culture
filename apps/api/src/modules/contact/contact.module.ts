import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { AdminContactController, PublicContactController } from "./contact.controller.js";
import { ContactService } from "./contact.service.js";

@Module({
  imports: [AuthModule, RbacModule],
  controllers: [AdminContactController, PublicContactController],
  providers: [ContactService],
})
export class ContactModule {}
