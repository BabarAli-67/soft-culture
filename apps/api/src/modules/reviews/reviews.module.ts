import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { RbacModule } from "../rbac/rbac.module.js";
import { ReviewTokens } from "./review-token.js";
import { AdminReviewsController, PublicReviewsController } from "./reviews.controller.js";
import { ReviewsService } from "./reviews.service.js";

@Module({
  imports: [AuthModule, RbacModule],
  controllers: [PublicReviewsController, AdminReviewsController],
  providers: [ReviewsService, ReviewTokens],
  exports: [ReviewsService, ReviewTokens],
})
export class ReviewsModule {}
