import { createHash } from "node:crypto";
import { Controller, Get, HttpStatus, NotFoundException, Param, Query, Res } from "@nestjs/common";
import { ApiMovedPermanentlyResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { type MenuResponse, menuResponseSchema, type ProductResponse, productResponseSchema, slugSchema } from "@sc/shared";
import type { Response } from "express";
import { type BranchQuery, branchQuerySchema } from "../shop/branch.js";
import { CatalogueService } from "./catalogue.service.js";

/**
 * Lets caches keep this answer, with a strong ETag: Express then replies 304 when the
 * caller already has it. Not a @Header, because Nest sends those with errors too, and
 * a cached 404 would hide a product that has just been added.
 */
function cached<T>(response: Response, body: T): T {
  response.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  response.setHeader("ETag", `"${createHash("sha256").update(JSON.stringify(body)).digest("base64url")}"`);
  return body;
}

@Controller()
export class CatalogueController {
  constructor(private readonly catalogue: CatalogueService) {}

  @Get("menu")
  @ApiOperation({ summary: "Every visible category with its products and add-ons" })
  @ApiOkResponse({ standardSchema: menuResponseSchema })
  @ApiNotFoundResponse({ description: "No such branch" })
  async menu(
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MenuResponse> {
    return cached(response, await this.catalogue.menu(branch));
  }

  @Get("products/:slug")
  @ApiOperation({ summary: "One product with its add-ons" })
  @ApiOkResponse({ standardSchema: productResponseSchema })
  @ApiMovedPermanentlyResponse({ description: "The product has a new slug: see `slug` in the body, or the Location header" })
  @ApiNotFoundResponse({ description: "No such product, or it is no longer on the menu" })
  async product(
    @Param("slug") slug: string,
    @Query({ schema: branchQuerySchema }) { branch }: BranchQuery,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ProductResponse | { slug: string }> {
    if (!slugSchema.safeParse(slug).success) throw new NotFoundException("No product with that address");

    const result = await this.catalogue.product(branch, slug);
    if ("product" in result) return cached(response, result.product);
    response.status(HttpStatus.MOVED_PERMANENTLY).location(`/v1/products/${result.movedTo}?branch=${branch}`);
    return cached(response, { slug: result.movedTo });
  }
}
