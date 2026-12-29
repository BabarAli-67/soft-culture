import { BadRequestException, Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { contactRequestSchema, contactResponseSchema } from "@sc/shared";
import type { Request } from "express";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { ContactService } from "./contact.service.js";

const SEND_LIMIT = { default: { ttl: 60_000, limit: 3 } };

@Controller("contact")
export class PublicContactController {
  constructor(private readonly contact: ContactService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(SEND_LIMIT)
  @ApiOperation({ summary: "Send a message to the shop" })
  @ApiOkResponse({ standardSchema: contactResponseSchema })
  async submit(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: contactRequestSchema }) body: z.infer<typeof contactRequestSchema>,
    @Req() request: Request,
  ): Promise<{ ok: true }> {
    // The hidden "website" field, filled only by bots, means the request is
    // spam. The server reads it as "the person is probably a bot" and quietly
    // drops the message — no error back, so a scanner cannot tell it was caught.
    if (body.website && body.website.length > 0) return { ok: true };
    if (body.iAmHuman !== true) throw new BadRequestException("Please tick the box to confirm you are a person.");
    const branchId = await this.contact.branchId(branch);
    await this.contact.save({
      branchId,
      name: body.name,
      email: body.email,
      phone: body.phone,
      subject: body.subject,
      body: body.body,
      ip: request.ip,
    });
    return { ok: true };
  }
}

@Controller("admin/contact")
@UseGuards(StaffGuard)
export class AdminContactController {
  constructor(private readonly contact: ContactService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("settings.view")
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const messages = await this.contact.listForAdmin(await this.contact.branchId(branch));
    return { messages };
  }
}
