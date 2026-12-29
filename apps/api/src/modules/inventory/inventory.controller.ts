import { Body, Controller, Get, Header, Ip, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type Correction,
  correctionSchema,
  type DeductionSettings,
  deductionSettingsSchema,
  type Movements,
  movementsQuerySchema,
  movementsSchema,
  type Reconcile,
  reconcileSchema,
  type Restock,
  restockSchema,
  type StockList,
  stockListSchema,
  type StockMoveResult,
  stockMoveResultSchema,
  type Wastage,
  wastageSchema,
} from "@sc/shared";
import type { z } from "zod";
import { CurrentStaff } from "../auth/current-staff.decorator.js";
import { StaffGuard } from "../auth/staff.guard.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { InventoryService } from "./inventory.service.js";

const movementsAskSchema = branchQuerySchema.extend(movementsQuerySchema.shape);

type Branch = { branch: string };

/**
 * The store room: what is on the shelves, every change ever made to it, and the
 * three changes staff may make by hand. Sales move stock by themselves, in the
 * background, and are never written from here.
 */
@Controller("admin/inventory")
@UseGuards(StaffGuard)
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get("stock")
  @Header("Cache-Control", "no-store")
  @RequirePermission("inventory.view")
  @ApiOperation({ summary: "What is on the shelves right now" })
  @ApiOkResponse({ standardSchema: stockListSchema })
  stock(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<StockList> {
    return this.inventory.stockList(branch);
  }

  @Get("movements")
  @Header("Cache-Control", "no-store")
  @RequirePermission("inventory.view")
  @ApiOperation({ summary: "Every change to the store room, newest first" })
  @ApiOkResponse({ standardSchema: movementsSchema })
  movements(@Query({ schema: movementsAskSchema }) query: z.infer<typeof movementsAskSchema>): Promise<Movements> {
    const { branch, ...rest } = query;
    return this.inventory.movements(branch, rest);
  }

  @Get("reconcile")
  @Header("Cache-Control", "no-store")
  @RequirePermission("inventory.view")
  @ApiOperation({ summary: "Check that the ledger and the shelves still agree" })
  @ApiOkResponse({ standardSchema: reconcileSchema })
  reconcile(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<Reconcile> {
    return this.inventory.reconcile(branch);
  }

  @Post("restock")
  @RequirePermission("inventory.restock")
  @ApiOperation({ summary: "Stock arriving, with a draft expense for the books" })
  @ApiOkResponse({ standardSchema: stockMoveResultSchema })
  restock(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: restockSchema }) body: Restock,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<StockMoveResult> {
    return this.inventory.restock(branch, body, { staff, ip });
  }

  @Post("wastage")
  @RequirePermission("inventory.wastage")
  @ApiOperation({ summary: "Stock spilled, burnt or out of date" })
  @ApiOkResponse({ standardSchema: stockMoveResultSchema })
  wastage(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: wastageSchema }) body: Wastage,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<StockMoveResult> {
    return this.inventory.wastage(branch, body, { staff, ip });
  }

  @Post("correction")
  @RequirePermission("inventory.adjust")
  @ApiOperation({ summary: "Put the figure right after a count" })
  @ApiOkResponse({ standardSchema: stockMoveResultSchema })
  correction(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: correctionSchema }) body: Correction,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<StockMoveResult> {
    return this.inventory.correction(branch, body, { staff, ip });
  }

  @Get("settings")
  @Header("Cache-Control", "no-store")
  @RequirePermission("inventory.view")
  @ApiOperation({ summary: "When stock comes off, and how much is kept back" })
  @ApiOkResponse({ standardSchema: deductionSettingsSchema })
  settings(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<DeductionSettings> {
    return this.inventory.settings(branch);
  }

  @Put("settings")
  @RequirePermission("inventory.adjust")
  @ApiOperation({ summary: "Change when stock comes off" })
  @ApiOkResponse({ standardSchema: deductionSettingsSchema })
  saveSettings(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: deductionSettingsSchema }) body: DeductionSettings,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<DeductionSettings> {
    return this.inventory.saveSettings(branch, body, { staff, ip });
  }
}
