import { Body, Controller, Get, Header, HttpCode, HttpStatus, Ip, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiConflictResponse, ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { KDS_COLUMNS, type KdsBoard, kdsBoardSchema, type KdsTapResponse, kdsTapResponseSchema, orderCodeSchema } from "@sc/shared";
import { z } from "zod";
import { CurrentStaff } from "../auth/current-staff.decorator.js";
import { StaffGuard } from "../auth/staff.guard.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { type BranchQuery, branchQuerySchema } from "../shop/branch.js";
import { KdsService } from "./kds.service.js";

const codeParamSchema = z.object({ code: orderCodeSchema });
/** The column the screen was showing. A tap on a stale board is refused, not guessed at. */
const tapSchema = z.object({ from: z.enum(KDS_COLUMNS) });

/** The kitchen screen. Everyone who works here may use it; nobody else can reach it. */
@Controller("admin/kds")
@UseGuards(StaffGuard)
export class KdsController {
  constructor(private readonly kds: KdsService) {}

  @Get("board")
  @Header("Cache-Control", "no-store")
  @RequirePermission("kds.view")
  @ApiOperation({ summary: "Everything the kitchen still has to make, oldest first" })
  @ApiOkResponse({ standardSchema: kdsBoardSchema })
  board(@Query({ schema: branchQuerySchema }) { branch }: BranchQuery): Promise<KdsBoard> {
    return this.kds.board(branch);
  }

  @Post(":code/advance")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("kds.advance")
  @ApiOperation({ summary: "One tap: the ticket moves to the next column" })
  @ApiOkResponse({ standardSchema: kdsTapResponseSchema })
  @ApiConflictResponse({ description: "The ticket had already moved, so the tap meant nothing" })
  async advance(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Body({ schema: tapSchema }) { from }: z.infer<typeof tapSchema>,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<KdsTapResponse> {
    const { ticket, undoUntil } = await this.kds.advance(branch, code, from, staff, ip);
    return { ticket, undoUntil: undoUntil.toISOString() };
  }

  @Post(":code/undo")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @RequirePermission("kds.undo")
  @ApiOperation({ summary: "Take the last tap back, within a few seconds of making it" })
  @ApiOkResponse({ standardSchema: kdsTapResponseSchema })
  @ApiConflictResponse({ description: "Too late, somebody else's tap, or the ticket has moved again" })
  async undo(
    @Param({ schema: codeParamSchema }) { code }: z.infer<typeof codeParamSchema>,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<KdsTapResponse> {
    return { ticket: await this.kds.undo(branch, code, staff, ip), undoUntil: null };
  }
}
