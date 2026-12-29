import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Ip, Param, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiConflictResponse, ApiHeader, ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type AdminMaterial,
  adminMaterialListSchema,
  adminMaterialSchema,
  idSchema,
  type MaterialWrite,
  materialWriteSchema,
  type RecipeSave,
  recipeSaveSchema,
  type RecipeView,
  recipeViewSchema,
} from "@sc/shared";
import { z } from "zod";
import { CurrentStaff } from "../../auth/current-staff.decorator.js";
import { StaffGuard } from "../../auth/staff.guard.js";
import type { AccessClaims } from "../../auth/tokens.service.js";
import { RequirePermission } from "../../rbac/permission.decorator.js";
import { branchQuerySchema } from "../../shop/branch.js";
import { version } from "./catalogue.support.js";
import { RecipesService } from "./recipes.service.js";

const idParamSchema = z.object({ id: idSchema });
const archivedQuerySchema = branchQuerySchema.extend({ archived: z.stringbool().default(false) });
const archiveBodySchema = z.object({ archived: z.boolean() });

type Id = z.infer<typeof idParamSchema>;
type Branch = { branch: string };

/**
 * What the kitchen buys, and what goes into each drink. Amounts are always in
 * the material's own unit; a line written in any other is refused.
 */
@Controller("admin")
@UseGuards(StaffGuard)
export class RecipesController {
  constructor(private readonly recipes: RecipesService) {}

  /* ---------------------------------------------------------- materials */

  @Get("materials")
  @Header("Cache-Control", "no-store")
  @RequirePermission("inventory.view")
  @ApiOperation({ summary: "Every raw material, by name" })
  @ApiOkResponse({ standardSchema: adminMaterialListSchema })
  materials(@Query({ schema: archivedQuerySchema }) { branch, archived }: z.infer<typeof archivedQuerySchema>): Promise<{ materials: AdminMaterial[] }> {
    return this.recipes.materials(branch, archived);
  }

  @Post("materials")
  @RequirePermission("inventory.adjust")
  @ApiOperation({ summary: "Add a raw material" })
  @ApiOkResponse({ standardSchema: adminMaterialSchema })
  add(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: materialWriteSchema }) body: MaterialWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminMaterial> {
    return this.recipes.addMaterial(branch, body, { staff, ip });
  }

  @Patch("materials/:id")
  @RequirePermission("inventory.adjust")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiConflictResponse({ description: "Somebody else saved first, or the unit is in use" })
  @ApiOperation({ summary: "Edit a raw material" })
  @ApiOkResponse({ standardSchema: adminMaterialSchema })
  edit(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: materialWriteSchema }) body: MaterialWrite,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminMaterial> {
    return this.recipes.editMaterial(branch, id, body, version(seen, "material"), { staff, ip });
  }

  @Post("materials/:id/archive")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("inventory.adjust")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiOperation({ summary: "Put a raw material away, or bring it back" })
  @ApiOkResponse({ standardSchema: adminMaterialSchema })
  archive(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: archiveBodySchema }) { archived }: z.infer<typeof archiveBodySchema>,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminMaterial> {
    return this.recipes.archiveMaterial(branch, id, archived, version(seen, "material"), { staff, ip });
  }

  /* ------------------------------------------------------------ recipes */

  @Get("catalogue/products/:id/recipe")
  @Header("Cache-Control", "no-store")
  @RequirePermission("inventory.view")
  @ApiOperation({ summary: "What goes into one of this drink" })
  @ApiOkResponse({ standardSchema: recipeViewSchema })
  productRecipe(@Param({ schema: idParamSchema }) { id }: Id, @Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<RecipeView> {
    return this.recipes.productRecipe(branch, id);
  }

  @Put("catalogue/products/:id/recipe")
  @RequirePermission("inventory.adjust")
  @ApiOperation({ summary: "Save the whole recipe for a drink" })
  @ApiOkResponse({ standardSchema: recipeViewSchema })
  saveProductRecipe(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: recipeSaveSchema }) body: RecipeSave,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<RecipeView> {
    return this.recipes.saveProductRecipe(branch, id, body.lines, { staff, ip });
  }

  @Get("catalogue/add-on-options/:id/recipe")
  @Header("Cache-Control", "no-store")
  @RequirePermission("inventory.view")
  @ApiOperation({ summary: "What this add-on changes: oat milk out, oat milk in" })
  @ApiOkResponse({ standardSchema: recipeViewSchema })
  optionRecipe(@Param({ schema: idParamSchema }) { id }: Id, @Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<RecipeView> {
    return this.recipes.optionRecipe(branch, id);
  }

  @Put("catalogue/add-on-options/:id/recipe")
  @RequirePermission("inventory.adjust")
  @ApiOperation({ summary: "Save what an add-on changes. An amount may be negative" })
  @ApiOkResponse({ standardSchema: recipeViewSchema })
  saveOptionRecipe(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: recipeSaveSchema }) body: RecipeSave,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<RecipeView> {
    return this.recipes.saveOptionRecipe(branch, id, body.lines, { staff, ip });
  }
}
