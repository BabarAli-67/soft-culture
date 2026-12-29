import { Body, Controller, Get, Header, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  adminAssignRiderRequestSchema,
  adminRiderWriteSchema,
  adminRidersListSchema,
  idSchema,
  orderCodeSchema,
} from "@sc/shared";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { RidersService } from "./riders.service.js";

const idParamSchema = z.object({ id: idSchema });
const codeParamSchema = z.object({ code: orderCodeSchema });

@Controller("admin")
@UseGuards(StaffGuard)
export class AdminRidersController {
  constructor(private readonly riders: RidersService) {}

  @Get("riders")
  @Header("Cache-Control", "no-store")
  @RequirePermission("delivery.view")
  @ApiOperation({ summary: "Riders and whether they are busy" })
  @ApiOkResponse({ standardSchema: adminRidersListSchema })
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const riders = await this.riders.listForAdmin(await this.riders.branchId(branch));
    return { riders };
  }

  @Post("riders")
  @RequirePermission("delivery.assign")
  async create(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: adminRiderWriteSchema }) body: z.infer<typeof adminRiderWriteSchema>,
  ) {
    return this.riders.createRider(await this.riders.branchId(branch), body);
  }

  @Put("riders/:id")
  @RequirePermission("delivery.assign")
  async update(
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: adminRiderWriteSchema }) body: z.infer<typeof adminRiderWriteSchema>,
  ) {
    return this.riders.updateRider(id, body);
  }

  @Post("orders/:code/assign-rider")
  @RequirePermission("delivery.assign")
  async assign(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Param({ schema: codeParamSchema }) { code }: { code: string },
    @Body({ schema: adminAssignRiderRequestSchema }) body: z.infer<typeof adminAssignRiderRequestSchema>,
  ) {
    const branchId = await this.riders.branchId(branch);
    const orderId = await this.riders.orderIdByCode(branchId, code);
    await this.riders.assign(orderId, body.riderId);
    return { ok: true };
  }
}
