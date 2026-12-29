import { Body, Controller, Delete, Get, Header, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { idSchema, upsellRuleWriteSchema, upsellRulesListSchema, upsellSuggestionsSchema } from "@sc/shared";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { UpsellService } from "./upsell.service.js";

const idParamSchema = z.object({ id: idSchema });
const suggestQuerySchema = z.object({ branch: z.string().default("main"), productId: idSchema });

/** Panel CRUD for upsell rules. Managers and up. */
@Controller("admin/upsell")
@UseGuards(StaffGuard)
export class AdminUpsellController {
  constructor(private readonly upsell: UpsellService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("products.view")
  @ApiOperation({ summary: "Every upsell rule" })
  @ApiOkResponse({ standardSchema: upsellRulesListSchema })
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const rules = await this.upsell.list(await this.upsell.branchId(branch));
    return { rules };
  }

  @Post()
  @RequirePermission("products.manage")
  async create(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: upsellRuleWriteSchema }) body: z.infer<typeof upsellRuleWriteSchema>,
  ) {
    return this.upsell.create(await this.upsell.branchId(branch), { ...body, pricePaisa: body.pricePaisa });
  }

  @Put(":id")
  @RequirePermission("products.manage")
  async update(
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: upsellRuleWriteSchema }) body: z.infer<typeof upsellRuleWriteSchema>,
  ) {
    return this.upsell.update(id, { ...body, pricePaisa: body.pricePaisa });
  }

  @Delete(":id")
  @RequirePermission("products.manage")
  async remove(@Param({ schema: idParamSchema }) { id }: { id: string }) {
    await this.upsell.remove(id);
    return { ok: true };
  }
}

/** Public: the shop website asks for a suggestion after each Add to Cart. */
@Controller("upsell")
export class PublicUpsellController {
  constructor(private readonly upsell: UpsellService) {}

  @Get("suggest")
  @ApiOperation({ summary: "A suggestion after adding to cart" })
  @ApiOkResponse({ standardSchema: upsellSuggestionsSchema })
  async suggest(@Query({ schema: suggestQuerySchema }) { branch, productId }: z.infer<typeof suggestQuerySchema>) {
    const found = await this.upsell.suggestFor(branch, productId);
    return { suggestions: found ? [found] : [] };
  }
}
