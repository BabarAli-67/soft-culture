import { Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { type Dashboard, dashboardSchema, rangeQuerySchema } from "@sc/shared";
import type { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { ReportsService } from "./reports.service.js";

const dashboardAskSchema = branchQuerySchema.extend(rangeQuerySchema.shape);

/** The numbers the dashboard draws. Managers and the super admin. */
@Controller("admin/reports")
@UseGuards(StaffGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("dashboard")
  @Header("Cache-Control", "no-store")
  @RequirePermission("dashboard.view")
  @ApiOperation({ summary: "Takings, orders, top sellers and low stock" })
  @ApiOkResponse({ standardSchema: dashboardSchema })
  dashboard(@Query({ schema: dashboardAskSchema }) query: z.infer<typeof dashboardAskSchema>): Promise<Dashboard> {
    const { branch, ...range } = query;
    return this.reports.dashboard(branch, range);
  }
}
