import { Body, Controller, Delete, Get, Header, HttpCode, Ip, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type Brand,
  brandSchema,
  type Closure,
  closureSchema,
  closureWriteSchema,
  idSchema,
  type OpenNow,
  openNowSchema,
  type Settings,
  settingsSchema,
  type Template,
  templateSchema,
  templateWriteSchema,
  type Trading,
  tradingSchema,
  type WeeklyHours,
  weeklyHoursSchema,
} from "@sc/shared";
import { z } from "zod";
import { CurrentStaff } from "../auth/current-staff.decorator.js";
import { StaffGuard } from "../auth/staff.guard.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { SettingsService } from "./settings.service.js";

type Branch = { branch: string };

/**
 * What the shop can change about itself. Reading needs settings.view, changing
 * needs settings.manage, and by the blueprint matrix both belong to the super
 * admin alone.
 */
@Controller("admin/settings")
@UseGuards(StaffGuard)
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("settings.view")
  @ApiOperation({ summary: "Everything the settings screen shows" })
  @ApiOkResponse({ standardSchema: settingsSchema })
  read(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<Settings> {
    return this.settings.read(branch);
  }

  @Put("brand")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "The shop's name, address and contacts" })
  @ApiOkResponse({ standardSchema: settingsSchema })
  saveBrand(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: brandSchema }) body: Brand,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Settings> {
    return this.settings.saveBrand(branch, body, { staff, ip });
  }

  @Put("trading")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Tax, delivery, ways to pay and the cash limit" })
  @ApiOkResponse({ standardSchema: settingsSchema })
  saveTrading(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: tradingSchema }) body: Trading,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Settings> {
    return this.settings.saveTrading(branch, body, { staff, ip });
  }

  @Put("hours")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "The weekly opening hours, all of them at once" })
  @ApiOkResponse({ standardSchema: settingsSchema })
  saveHours(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: weeklyHoursSchema }) body: WeeklyHours,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Settings> {
    return this.settings.saveHours(branch, body, { staff, ip });
  }

  @Put("open-now")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Shut the shop now, or open it, or go back to the hours" })
  @ApiOkResponse({ standardSchema: settingsSchema })
  setOpenNow(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: openNowSchema }) body: OpenNow,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Settings> {
    return this.settings.setOpenNow(branch, body, { staff, ip });
  }

  @Post("closures")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "A holiday, or a stretch of days the shop is shut" })
  @ApiOkResponse({ standardSchema: closureSchema })
  addClosure(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: closureWriteSchema }) body: z.infer<typeof closureWriteSchema>,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Closure> {
    return this.settings.addClosure(branch, body, { staff, ip });
  }

  @Delete("closures/:id")
  @HttpCode(204)
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Take a closure off again" })
  removeClosure(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param("id", { schema: idSchema }) id: string,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<void> {
    return this.settings.removeClosure(branch, id, { staff, ip });
  }

  @Put("templates")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "What a message to a customer says" })
  @ApiOkResponse({ standardSchema: templateSchema })
  saveTemplate(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: templateWriteSchema }) body: z.infer<typeof templateWriteSchema>,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Template> {
    return this.settings.saveTemplate(branch, body, { staff, ip });
  }
}
