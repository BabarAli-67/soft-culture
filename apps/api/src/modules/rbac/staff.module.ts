import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "./rbac.module.js";
import { StaffController } from "./staff.controller.js";

/**
 * The staff screen's own routes. Kept apart from RbacModule because the guard
 * they use lives in AuthModule, which reads the rights from RbacModule: one
 * module holding both would be a circle.
 */
@Module({ imports: [AuthModule, RbacModule], controllers: [StaffController] })
export class StaffModule {}
