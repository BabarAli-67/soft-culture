import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Ip, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiConflictResponse, ApiHeader, ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type AddOnGroupWrite,
  addOnGroupWriteSchema,
  type AddOnOptionWrite,
  addOnOptionWriteSchema,
  type AdminAddOnGroup,
  adminAddOnGroupSchema,
  adminAddOnListSchema,
  type AdminCategory,
  adminCategoryListSchema,
  adminCategorySchema,
  type AdminProductDetail,
  adminProductDetailSchema,
  type AdminProductList,
  adminProductListSchema,
  adminProductQuerySchema,
  type CategoryWrite,
  categoryWriteSchema,
  idSchema,
  type ProductWrite,
  productWriteSchema,
} from "@sc/shared";
import { z } from "zod";
import { CurrentStaff } from "../../auth/current-staff.decorator.js";
import { StaffGuard } from "../../auth/staff.guard.js";
import type { AccessClaims } from "../../auth/tokens.service.js";
import { RequirePermission } from "../../rbac/permission.decorator.js";
import { branchQuerySchema } from "../../shop/branch.js";
import { AdminCatalogueService } from "./admin-catalogue.service.js";
import { version } from "./catalogue.support.js";

const idParamSchema = z.object({ id: idSchema });
const archivedQuerySchema = branchQuerySchema.extend({ archived: z.stringbool().default(false) });
const productQuerySchema = adminProductQuerySchema.extend(branchQuerySchema.shape);
const archiveBodySchema = z.object({ archived: z.boolean() });

type Id = z.infer<typeof idParamSchema>;
type Archived = z.infer<typeof archivedQuerySchema>;
type ArchiveBody = z.infer<typeof archiveBodySchema>;

/**
 * The menu, as the shop edits it. Every route needs a signed-in member of
 * staff with the right named on it; every save says which version it saw, so
 * two people cannot quietly overwrite each other. Nothing here deletes a row.
 */
@Controller("admin/catalogue")
@UseGuards(StaffGuard)
export class AdminCatalogueController {
  constructor(private readonly catalogue: AdminCatalogueService) {}

  /* ------------------------------------------------------------ categories */

  @Get("categories")
  @Header("Cache-Control", "no-store")
  @RequirePermission("categories.view")
  @ApiOperation({ summary: "Every category, in the order they are shown" })
  @ApiOkResponse({ standardSchema: adminCategoryListSchema })
  categories(@Query({ schema: archivedQuerySchema }) { branch, archived }: Archived): Promise<{ categories: AdminCategory[] }> {
    return this.catalogue.categories(branch, archived);
  }

  @Post("categories")
  @RequirePermission("categories.manage")
  @ApiOperation({ summary: "Add a category" })
  @ApiOkResponse({ standardSchema: adminCategorySchema })
  addCategory(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: categoryWriteSchema }) body: CategoryWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminCategory> {
    return this.catalogue.addCategory(branch, body, { staff, ip });
  }

  @Patch("categories/:id")
  @RequirePermission("categories.manage")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiConflictResponse({ description: "Somebody else saved first" })
  @ApiOperation({ summary: "Edit a category" })
  @ApiOkResponse({ standardSchema: adminCategorySchema })
  editCategory(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: categoryWriteSchema }) body: CategoryWrite,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminCategory> {
    return this.catalogue.editCategory(branch, id, body, version(seen, "category"), { staff, ip });
  }

  @Post("categories/:id/archive")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("categories.manage")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiOperation({ summary: "Put a category away, or bring it back. Nothing is deleted" })
  @ApiOkResponse({ standardSchema: adminCategorySchema })
  archiveCategory(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: archiveBodySchema }) { archived }: ArchiveBody,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminCategory> {
    return this.catalogue.archiveCategory(branch, id, archived, version(seen, "category"), { staff, ip });
  }

  /* -------------------------------------------------------------- products */

  @Get("products")
  @Header("Cache-Control", "no-store")
  @RequirePermission("products.view")
  @ApiOperation({ summary: "The drinks, with a search and a category filter" })
  @ApiOkResponse({ standardSchema: adminProductListSchema })
  products(@Query({ schema: productQuerySchema }) query: z.infer<typeof productQuerySchema>): Promise<AdminProductList> {
    const { branch, ...rest } = query;
    return this.catalogue.products(branch, rest);
  }

  @Get("products/:id")
  @Header("Cache-Control", "no-store")
  @RequirePermission("products.view")
  @ApiOperation({ summary: "One drink in full" })
  @ApiOkResponse({ standardSchema: adminProductDetailSchema })
  product(@Param({ schema: idParamSchema }) { id }: Id, @Query({ schema: branchQuerySchema }) { branch }: { branch: string }): Promise<AdminProductDetail> {
    return this.catalogue.product(branch, id);
  }

  @Post("products")
  @RequirePermission("products.manage")
  @ApiOperation({ summary: "Add a drink" })
  @ApiOkResponse({ standardSchema: adminProductDetailSchema })
  addProduct(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: productWriteSchema }) body: ProductWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminProductDetail> {
    return this.catalogue.addProduct(branch, body, { staff, ip });
  }

  @Patch("products/:id")
  @RequirePermission("products.manage")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiConflictResponse({ description: "Somebody else saved first" })
  @ApiOperation({ summary: "Edit a drink. A changed web address keeps the old one" })
  @ApiOkResponse({ standardSchema: adminProductDetailSchema })
  editProduct(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: productWriteSchema }) body: ProductWrite,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminProductDetail> {
    return this.catalogue.editProduct(branch, id, body, version(seen, "drink"), { staff, ip });
  }

  @Post("products/:id/archive")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("products.manage")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiOperation({ summary: "Take a drink off the menu, or put it back. Past orders keep it" })
  @ApiOkResponse({ standardSchema: adminProductDetailSchema })
  archiveProduct(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: archiveBodySchema }) { archived }: ArchiveBody,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminProductDetail> {
    return this.catalogue.archiveProduct(branch, id, archived, version(seen, "drink"), { staff, ip });
  }

  /* --------------------------------------------------------------- add-ons */

  @Get("add-on-groups")
  @Header("Cache-Control", "no-store")
  @RequirePermission("products.view")
  @ApiOperation({ summary: "Every add-on group with its options" })
  @ApiOkResponse({ standardSchema: adminAddOnListSchema })
  groups(@Query({ schema: archivedQuerySchema }) { branch, archived }: Archived): Promise<{ groups: AdminAddOnGroup[] }> {
    return this.catalogue.addOnGroups(branch, archived);
  }

  @Post("add-on-groups")
  @RequirePermission("products.manage")
  @ApiOperation({ summary: "Add an add-on group" })
  @ApiOkResponse({ standardSchema: adminAddOnGroupSchema })
  addGroup(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: addOnGroupWriteSchema }) body: AddOnGroupWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminAddOnGroup> {
    return this.catalogue.addGroup(branch, body, { staff, ip });
  }

  @Patch("add-on-groups/:id")
  @RequirePermission("products.manage")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiOperation({ summary: "Edit an add-on group" })
  @ApiOkResponse({ standardSchema: adminAddOnGroupSchema })
  editGroup(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: addOnGroupWriteSchema }) body: AddOnGroupWrite,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminAddOnGroup> {
    return this.catalogue.editGroup(branch, id, body, version(seen, "add-on group"), { staff, ip });
  }

  @Post("add-on-groups/:id/archive")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("products.manage")
  @ApiHeader({ name: "If-Match", required: true, description: "The version the screen is showing" })
  @ApiOperation({ summary: "Put an add-on group away, or bring it back" })
  @ApiOkResponse({ standardSchema: adminAddOnGroupSchema })
  archiveGroup(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: archiveBodySchema }) { archived }: ArchiveBody,
    @Headers("if-match") seen: string | undefined,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminAddOnGroup> {
    return this.catalogue.archiveGroup(branch, id, archived, version(seen, "add-on group"), { staff, ip });
  }

  @Post("add-on-groups/:id/options")
  @RequirePermission("products.manage")
  @ApiOperation({ summary: "Add an option to a group" })
  @ApiOkResponse({ standardSchema: adminAddOnGroupSchema })
  addOption(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: addOnOptionWriteSchema }) body: AddOnOptionWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminAddOnGroup> {
    return this.catalogue.addOption(branch, id, body, { staff, ip });
  }

  @Patch("add-on-options/:id")
  @RequirePermission("products.manage")
  @ApiOperation({ summary: "Edit one option" })
  @ApiOkResponse({ standardSchema: adminAddOnGroupSchema })
  editOption(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: addOnOptionWriteSchema }) body: AddOnOptionWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminAddOnGroup> {
    return this.catalogue.editOption(branch, id, body, { staff, ip });
  }

  @Post("add-on-options/:id/archive")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("products.manage")
  @ApiOperation({ summary: "Put one option away, or bring it back" })
  @ApiOkResponse({ standardSchema: adminAddOnGroupSchema })
  archiveOption(
    @Param({ schema: idParamSchema }) { id }: Id,
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: archiveBodySchema }) { archived }: ArchiveBody,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<AdminAddOnGroup> {
    return this.catalogue.archiveOption(branch, id, archived, { staff, ip });
  }
}
