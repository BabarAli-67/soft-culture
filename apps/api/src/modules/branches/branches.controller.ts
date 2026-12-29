import { Controller, Get, Header, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { branchesListSchema, nearestBranchResponseSchema } from "@sc/shared";
import { z } from "zod";
import { BranchesService } from "./branches.service.js";

const nearestQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

@Controller("branches")
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @Header("Cache-Control", "public, max-age=300")
  @ApiOperation({ summary: "Every branch the shop runs" })
  @ApiOkResponse({ standardSchema: branchesListSchema })
  async list() {
    const branches = await this.branches.list();
    return { branches };
  }

  @Get("nearest")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Pick the closest branch by latitude/longitude" })
  @ApiOkResponse({ standardSchema: nearestBranchResponseSchema })
  async nearest(@Query({ schema: nearestQuerySchema }) { lat, lng }: { lat: number; lng: number }) {
    return this.branches.nearest({ lat, lng });
  }
}
