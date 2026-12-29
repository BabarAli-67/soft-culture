import { Controller, Get, Header, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { slotsListSchema } from "@sc/shared";
import { branchQuerySchema } from "../shop/branch.js";
import { SlotsService } from "./slots.service.js";

@Controller("slots")
export class SlotsController {
  constructor(private readonly slots: SlotsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "The 15-minute slots a customer can pick" })
  @ApiOkResponse({ standardSchema: slotsListSchema })
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    return this.slots.list(branch);
  }
}
