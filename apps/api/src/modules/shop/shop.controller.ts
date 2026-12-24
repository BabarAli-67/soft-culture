import { Controller, Get, Header, Query } from "@nestjs/common";
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { type ShopStatusResponse, shopStatusResponseSchema } from "@sc/shared";
import { type BranchQuery, branchQuerySchema } from "./branch.js";
import { ShopService } from "./shop.service.js";

@Controller("shop")
export class ShopController {
  constructor(private readonly shop: ShopService) {}

  @Get("status")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Whether the shop is open, and when that changes" })
  @ApiOkResponse({ standardSchema: shopStatusResponseSchema })
  @ApiNotFoundResponse({ description: "No such branch" })
  status(@Query({ schema: branchQuerySchema }) { branch }: BranchQuery): Promise<ShopStatusResponse> {
    return this.shop.status(branch);
  }
}
