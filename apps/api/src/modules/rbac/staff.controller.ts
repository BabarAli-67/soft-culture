import { Body, Controller, Get, Header, HttpCode, Ip, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type AuditList,
  auditListSchema,
  auditQuerySchema,
  idSchema,
  type StaffInvite,
  staffInviteSchema,
  type StaffInvited,
  staffInvitedSchema,
  staffActiveSchema,
  staffListSchema,
  staffRoleSchema,
} from "@sc/shared";
import type { z } from "zod";
import { CurrentStaff } from "../auth/current-staff.decorator.js";
import { StaffGuard } from "../auth/staff.guard.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { RequirePermission } from "./permission.decorator.js";
import { StaffService } from "./staff.service.js";

/**
 * Who works here and what each of them may do. Super admin only, by the
 * blueprint matrix. Nobody can take their own rights away: the guard checks
 * the pass against the database before anything here runs.
 */
@Controller("admin/staff")
@UseGuards(StaffGuard)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("staff.view")
  @ApiOperation({ summary: "Everyone who works here" })
  @ApiOkResponse({ standardSchema: staffListSchema })
  async list(): Promise<z.infer<typeof staffListSchema>> {
    return { staff: await this.staff.list() };
  }

  @Get("history")
  @Header("Cache-Control", "no-store")
  @RequirePermission("staff.view")
  @ApiOperation({ summary: "What staff have done, newest first" })
  @ApiOkResponse({ standardSchema: auditListSchema })
  history(@Query({ schema: auditQuerySchema }) query: z.infer<typeof auditQuerySchema>): Promise<AuditList> {
    return this.staff.history(query);
  }

  @Post()
  @RequirePermission("staff.manage")
  @ApiOperation({ summary: "Add a person and give them a one-time password" })
  @ApiOkResponse({ standardSchema: staffInvitedSchema })
  invite(
    @Body({ schema: staffInviteSchema }) body: StaffInvite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<StaffInvited> {
    return this.staff.invite(staff.userId, body, ip);
  }

  @Put(":id/role")
  @HttpCode(204)
  @RequirePermission("staff.manage")
  @ApiOperation({ summary: "Change what somebody may do" })
  changeRole(
    @Param("id", { schema: idSchema }) id: string,
    @Body({ schema: staffRoleSchema }) body: z.infer<typeof staffRoleSchema>,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<void> {
    return this.staff.changeRole(staff.userId, id, body.role, ip);
  }

  @Post(":id/reset-password")
  @RequirePermission("staff.manage")
  @ApiOperation({ summary: "Issue a new one-time password and show it once" })
  @ApiOkResponse({ standardSchema: staffInvitedSchema })
  resetPassword(
    @Param("id", { schema: idSchema }) id: string,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<StaffInvited> {
    return this.staff.resetPassword(staff.userId, id, ip);
  }

  @Put(":id/active")
  @HttpCode(204)
  @RequirePermission("staff.manage")
  @ApiOperation({ summary: "Switch somebody on or off" })
  setActive(
    @Param("id", { schema: idSchema }) id: string,
    @Body({ schema: staffActiveSchema }) body: z.infer<typeof staffActiveSchema>,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<void> {
    return this.staff.setActive(staff.userId, id, body.isActive, ip);
  }
}
