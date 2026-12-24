import { BadRequestException, Body, Controller, Get, Header, HttpCode, HttpStatus, Inject, Ip, NotFoundException, Param, Post, Redirect, Req } from "@nestjs/common";
import { ApiBadRequestResponse, ApiOkResponse, ApiOperation, ApiParam } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { ENV, type Env } from "../../config/env.js";
import { BadSignatureError, PAYMENT_PROVIDERS, type PaymentProvider, type ProviderRequest } from "../payments/payment-provider.js";
import { PaymentsService } from "../payments/payments.service.js";

/** High: one company reports every customer's payment from the same few addresses. */
const WEBHOOK_LIMIT = { default: { ttl: 60_000, limit: 1_000 } };

const SLUG = { name: "provider", description: "jazzcash, easypaisa or safepay" };

/** What arrived, exactly as it arrived. Each company checks it its own way. */
function asRequest(request: Request, body: unknown): ProviderRequest {
  const headers = Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name, Array.isArray(value) ? value[0] : value]));
  const query = Object.fromEntries(Object.entries(request.query).map(([name, value]) => [name, String(Array.isArray(value) ? value[0] : value)]));
  return { body, query, headers, raw: typeof request.body === "string" ? request.body : JSON.stringify(body ?? {}) };
}

@Controller()
export class WebhooksController {
  constructor(
    private readonly payments: PaymentsService,
    @Inject(PAYMENT_PROVIDERS) private readonly providers: readonly PaymentProvider[],
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post("webhooks/:provider")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @Throttle(WEBHOOK_LIMIT)
  @ApiParam(SLUG)
  @ApiOperation({ summary: "A payment company tells us how a payment went. Safe to send more than once" })
  @ApiOkResponse({ description: "Received. The answer is the same whatever the message said" })
  @ApiBadRequestResponse({ description: "The signature is wrong. Nothing was changed" })
  async webhook(@Param("provider") slug: string, @Body() body: unknown, @Req() request: Request, @Ip() ip: string): Promise<Record<string, string>> {
    const provider = this.provider(slug);
    try {
      await this.payments.receive(provider, asRequest(request, body), ip);
    } catch (error) {
      // Says nothing about what was wrong: that would help someone who is guessing.
      if (error instanceof BadSignatureError) throw new BadRequestException("This message could not be verified");
      throw error;
    }
    return provider.acknowledge();
  }

  /**
   * Where a customer's browser lands on the way back. Some companies send a signed form,
   * which a web page cannot receive; others just add something to the address. Nothing
   * here is believed on its own: it only decides which order to show, and the order page
   * asks our own API how that order is doing.
   */
  @Post("payments/:provider/return")
  @Redirect()
  @ApiParam(SLUG)
  @ApiOperation({ summary: "Where a payment company sends the customer back. Leads to the order page" })
  back(@Param("provider") slug: string, @Body() body: unknown, @Req() request: Request, @Ip() ip: string): Promise<{ url: string; statusCode: number }> {
    return this.land(slug, body, request, ip);
  }

  @Get("payments/:provider/return")
  @Redirect()
  @ApiParam(SLUG)
  @ApiOperation({ summary: "The same, for companies that send the customer back with a plain link" })
  backFromLink(@Param("provider") slug: string, @Req() request: Request, @Ip() ip: string): Promise<{ url: string; statusCode: number }> {
    return this.land(slug, undefined, request, ip);
  }

  private async land(slug: string, body: unknown, request: Request, ip: string): Promise<{ url: string; statusCode: number }> {
    const code = await this.payments.returned(this.provider(slug), asRequest(request, body), ip);
    return { url: `${this.env.STOREFRONT_URL}${code ? `/order/${code}` : "/menu"}`, statusCode: HttpStatus.SEE_OTHER };
  }

  private provider(slug: string): PaymentProvider {
    const provider = this.providers.find((candidate) => candidate.slug === slug && candidate.ready);
    if (!provider) throw new NotFoundException();
    return provider;
  }
}
