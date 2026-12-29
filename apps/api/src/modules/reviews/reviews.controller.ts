import { BadRequestException, Body, Controller, Get, Header, NotFoundException, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { adminReviewsListSchema, favouritesListSchema, idSchema, reviewSubmittedSchema, reviewViewSchema, reviewWriteSchema } from "@sc/shared";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { ReviewTokens } from "./review-token.js";
import { ReviewsService } from "./reviews.service.js";

const tokenParamSchema = z.object({ token: z.string().min(1) });
const idParamSchema = z.object({ id: idSchema });
const approveBodySchema = z.object({ approved: z.boolean() });

@Controller("reviews")
export class PublicReviewsController {
  constructor(private readonly reviews: ReviewsService, private readonly tokens: ReviewTokens) {}

  @Get(":token")
  @ApiOperation({ summary: "Open a review link, show what to rate" })
  @ApiOkResponse({ standardSchema: reviewViewSchema })
  async view(@Param({ schema: tokenParamSchema }) { token }: { token: string }) {
    const payload = this.tokens.verify(token);
    if (!payload) throw new NotFoundException("That review link is not valid, or it has run out of time.");
    return this.reviews.viewByToken(payload.orderId);
  }

  @Post(":token")
  @ApiOperation({ summary: "Save a rating for that order" })
  @ApiOkResponse({ standardSchema: reviewSubmittedSchema })
  async submit(
    @Param({ schema: tokenParamSchema }) { token }: { token: string },
    @Body({ schema: reviewWriteSchema }) body: z.infer<typeof reviewWriteSchema>,
  ) {
    const payload = this.tokens.verify(token);
    if (!payload) throw new BadRequestException("That review link is not valid.");
    await this.reviews.submit(payload.orderId, body.stars, body.comment);
    return { ok: true as const };
  }

  @Get("favourites")
  @ApiOperation({ summary: "Customer favourites for the menu page" })
  @ApiOkResponse({ standardSchema: favouritesListSchema })
  async favourites(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const favourites = await this.reviews.favourites(branch);
    return { favourites };
  }
}

/** Panel moderation. The "coupons.manage" permission is reused for growth
 *  features that managers already handle. */
@Controller("admin/reviews")
@UseGuards(StaffGuard)
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("coupons.view")
  @ApiOperation({ summary: "Review queue" })
  @ApiOkResponse({ standardSchema: adminReviewsListSchema })
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const reviews = await this.reviews.listForAdmin(await this.reviews.branchId(branch));
    return { reviews };
  }

  @Patch(":id")
  @RequirePermission("coupons.manage")
  async setApproval(
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: approveBodySchema }) body: z.infer<typeof approveBodySchema>,
  ) {
    await this.reviews.setApproval(id, body.approved);
    return { ok: true };
  }
}
