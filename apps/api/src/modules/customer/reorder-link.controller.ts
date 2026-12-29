import { Controller, Get, Header, NotFoundException, Param } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import { type ReorderPlan, reorderPlanSchema } from "@sc/shared";
import { z } from "zod";
import { PrismaService } from "../../database/prisma.service.js";
import { CustomerService } from "./customer.service.js";
import { ReorderTokens } from "./reorder-token.js";

const tokenParamSchema = z.object({ token: z.string().trim().min(1).max(500) });

/**
 * The one-tap reorder link from the WhatsApp receipt. The token is
 * self-contained: it carries the order's id and when the link stops working,
 * signed. Nothing about the customer sits in the URL.
 *
 * The link opens for anyone who has it: they placed the order, and showing
 * the cart at today's prices is no more than they already know. Placing
 * the order itself still needs a phone, a code and the full checkout.
 */
@Controller("reorder")
export class ReorderLinkController {
  constructor(
    private readonly tokens: ReorderTokens,
    private readonly customers: CustomerService,
    private readonly prisma: PrismaService,
  ) {}

  @Get(":token")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Open a one-tap reorder link (good for 30 days)" })
  @ApiOkResponse({ standardSchema: reorderPlanSchema })
  async open(@Param({ schema: tokenParamSchema }) { token }: { token: string }): Promise<ReorderPlan> {
    const orderId = this.tokens.read(token);
    if (orderId === null) throw new NotFoundException("That reorder link is not valid, or it has run out of time.");
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true, code: true } });
    if (order === null) throw new NotFoundException("That order no longer exists.");
    return this.customers.reorder(order.customerId, order.code);
  }
}
