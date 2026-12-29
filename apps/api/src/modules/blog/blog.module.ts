import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ShopModule } from "../shop/shop.module.js";
import { AdminBlogController, PublicBlogController } from "./blog.controller.js";
import { BlogService } from "./blog.service.js";

@Module({
  imports: [AuthModule, RbacModule, ShopModule],
  controllers: [AdminBlogController, PublicBlogController],
  providers: [BlogService],
  exports: [BlogService],
})
export class BlogModule {}
