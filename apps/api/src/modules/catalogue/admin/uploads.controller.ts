import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Body, Controller, Get, Header, HttpCode, HttpStatus, NotFoundException, Param, Put, Req, Res, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { IMAGE_EXTENSIONS, type ImageType, MOST_IMAGE_BYTES, type UploadAsk, uploadAskSchema, type UploadLink, uploadLinkSchema } from "@sc/shared";
import type { Request, Response } from "express";
import { z } from "zod";
import { StaffGuard } from "../../auth/staff.guard.js";
import { RequirePermission } from "../../rbac/permission.decorator.js";
import { BadUploadException } from "./catalogue.problems.js";
import { StorageService } from "./storage.service.js";

/** Only the shape this API itself hands out: a year and one uuid with a photo's extension. */
const fileParamSchema = z.object({
  year: z.string().regex(/^\d{4}$/),
  file: z.string().regex(/^[0-9a-f-]{36}\.(jpg|png|webp)$/),
});

const ticketParamSchema = z.object({ ticket: z.uuid() });

const TYPE_OF: Record<string, ImageType> = Object.fromEntries(
  Object.entries(IMAGE_EXTENSIONS).map(([type, extension]) => [extension, type as ImageType]),
);

/**
 * Photos for the menu.
 *
 * Asking for a link needs a signed-in member of staff. The upload itself is
 * let through on the strength of the link, exactly as a presigned storage link
 * would be: it is random, it is good once, and it runs out in fifteen minutes.
 */
@Controller()
export class UploadsController {
  constructor(private readonly storage: StorageService) {}

  @Put("admin/catalogue/uploads/:ticket")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Send the photo itself, to a link asked for above" })
  async take(
    @Param({ schema: ticketParamSchema }) { ticket }: z.infer<typeof ticketParamSchema>,
    @Req() request: Request,
  ): Promise<{ imageUrl: string }> {
    const bytes = request.body;
    if (!Buffer.isBuffer(bytes)) throw new BadUploadException("Send the photo as the body of the request");
    return this.storage.accept(ticket, request.header("content-type"), bytes);
  }

  @Get("uploads/products/:year/:file")
  @Header("Cache-Control", "public, max-age=31536000, immutable")
  @ApiOperation({ summary: "A photo this API is keeping itself" })
  async photo(@Param({ schema: fileParamSchema }) { year, file }: z.infer<typeof fileParamSchema>, @Res() response: Response): Promise<void> {
    const where = join(this.storage.localRoot, "products", year, file);
    const found = await stat(where).catch(() => null);
    if (found === null || !found.isFile()) throw new NotFoundException({ message: "No such photo", members: { code: "NOT_FOUND" } });

    const extension = file.split(".").pop() ?? "";
    response.setHeader("Content-Type", TYPE_OF[extension] ?? "application/octet-stream");
    response.setHeader("Content-Length", found.size);
    createReadStream(where).pipe(response);
  }
}

/** Asking for an upload link. Separate, so the PUT above carries no guard. */
@Controller("admin/catalogue")
@UseGuards(StaffGuard)
export class UploadLinksController {
  constructor(private readonly storage: StorageService) {}

  @Put("uploads")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("products.manage")
  @ApiOperation({ summary: `Ask for a one-time link to upload one photo, at most ${MOST_IMAGE_BYTES} bytes` })
  @ApiOkResponse({ standardSchema: uploadLinkSchema })
  link(@Body({ schema: uploadAskSchema }) ask: UploadAsk): Promise<UploadLink> {
    return this.storage.link(ask);
  }
}
