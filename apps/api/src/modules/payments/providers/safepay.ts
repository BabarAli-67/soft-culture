import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Env } from "../../../config/env.js";
import {
  BadSignatureError,
  type DeclineReason,
  type PaymentAttempt,
  type PaymentMessage,
  type PaymentOutcome,
  type PaymentProvider,
  type PaymentRecord,
  ProviderDownError,
  type ProviderRequest,
  type StartedPayment,
} from "../payment-provider.js";
import { declineFrom } from "./decline.js";

/**
 * Safepay (getsafepay.com) for debit and credit cards, including the bank's extra
 * security step. Unlike JazzCash, a payment is opened by calling Safepay first; the
 * customer is then sent to a page of theirs, and the answer comes back as a signed
 * webhook. Built from https://safepay-docs.netlify.app. Points marked CHECK could not
 * be confirmed there: try them in Safepay's sandbox before taking real money.
 *
 * Why Safepay (and not Stripe):
 *   Stripe is not available to most businesses registered in Pakistan. Safepay is
 *   the local gateway of choice here; PayFast (payfast.pk) is the usual fallback.
 *   Both support card and wallet, both redirect the customer to their own hosted
 *   page, and both send a signed webhook back.
 *
 * IMPORTANT — card details never touch this server. We redirect the customer to
 *   Safepay's hosted page; the PAN/CVV are entered there and we get only a token
 *   and a status. Do not add a "card number" field anywhere in the apps, and do
 *   not log the provider's request/response bodies in plain text. The same rule
 *   applies if we ever swap Safepay for PayFast.
 */

const PAID = "payment.succeeded";
const FAILED = "payment.failed";
/** Money moved, but not into this order. Our own rules then call a person. */
const OUT_OF_BAND = new Set(["payment.refunded", "void.succeeded", "authorization.reversed"]);
/** Authorised but not captured yet: another message follows. */
const PENDING = new Set(["authorization.succeeded"]);

/** CHECK: Safepay documents one example code, not a list. */
const DECLINES: Record<string, DeclineReason> = {
  PAYMENT_METHOD_ERROR: "STOPPED_BY_BANK",
  INSUFFICIENT_FUNDS: "NO_MONEY",
  AUTHENTICATION_ERROR: "WRONG_DETAILS",
  PROCESSOR_ERROR: "PROVIDER_DOWN",
  VALIDATION_ERROR: "WRONG_DETAILS",
};
const declineOf = declineFrom(DECLINES);

const trackerSchema = z.object({ data: z.object({ tracker: z.object({ token: z.string().min(1) }) }) });
const passportSchema = z.object({ data: z.string().min(1) });
const reportSchema = z.object({
  data: z.object({
    tracker: z.object({
      token: z.string(),
      state: z.string(),
      purchase_totals: z.object({ base_amount: z.object({ amount: z.number(), currency: z.string() }).partial() }).partial().optional(),
    }),
  }),
});

const webhookSchema = z.object({
  type: z.string(),
  data: z
    .object({
      tracker: z.string(),
      amount: z.number(),
      currency: z.string(),
      state: z.string(),
      category: z.string(),
      code: z.union([z.string(), z.number()]),
      metadata: z.object({ order_id: z.string() }).partial(),
    })
    .partial(),
});

interface Options {
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class Safepay implements PaymentProvider {
  readonly method = "CARD";
  readonly slug = "safepay";
  private readonly timeoutMs: number;
  private readonly send: typeof fetch;
  private readonly keys: { api: string; secret: string; webhook: string; storefront: string } | null;

  constructor(
    private readonly env: Env,
    { timeoutMs = 8_000, fetch: send = fetch }: Options = {},
  ) {
    this.timeoutMs = timeoutMs;
    this.send = send;
    const { SAFEPAY_API_KEY: api, SAFEPAY_SECRET_KEY: secret, SAFEPAY_WEBHOOK_SECRET: webhook, STOREFRONT_URL: storefront } = env;
    this.keys = api && secret && webhook && storefront ? { api, secret, webhook, storefront } : null;
  }

  get ready(): boolean {
    return this.keys !== null;
  }

  private get configured() {
    if (!this.keys) throw new Error("Safepay is not set up");
    return this.keys;
  }

  /** Safepay gives the id; this is ours, and travels as metadata.order_id. */
  newReference(): string {
    return `sfpy_${randomUUID()}`;
  }

  /**
   * Opens a payment with Safepay, then builds the address of their payment page.
   * CHECK: Safepay's own guide builds that address with their toolkit and never writes
   * it out, so the parts below are read off their toolkit. SAFEPAY_CHECKOUT_URL overrides it.
   */
  async start({ reference, orderCode, amountPaisa, providerTxnId }: PaymentAttempt): Promise<StartedPayment> {
    const { api, storefront } = this.configured;
    // One payment, one tracker: asking again only gets a fresh hour-long pass for it.
    const tracker =
      providerTxnId ??
      trackerSchema.parse(
        await this.ask("POST", "/order/payments/v3/", {
          merchant_api_key: api,
          intent: "CYBERSOURCE",
          mode: "payment",
          currency: "PKR",
          amount: this.amountOut(amountPaisa),
          metadata: { source: "hosted", order_id: reference, order_code: orderCode },
        }),
      ).data.tracker.token;
    const passport = passportSchema.parse(await this.ask("POST", "/client/passport/v1/token", {})).data;

    const url = new URL(this.env.SAFEPAY_CHECKOUT_URL || `${this.host}/embedded/`);
    for (const [name, value] of Object.entries({
      tracker,
      tbt: passport,
      environment: this.env.SAFEPAY_ENVIRONMENT,
      source: "hosted",
      redirect_url: `${this.env.API_PUBLIC_URL ?? ""}/v1/payments/safepay/return`,
      cancel_url: `${storefront}/order/${orderCode}`,
    })) {
      url.searchParams.set(name, value);
    }
    return { step: { next: "REDIRECT", url: url.href }, providerTxnId: tracker };
  }

  /** HMAC-SHA512 over exactly the bytes that arrived, keyed with the endpoint's own secret. */
  read({ body, raw, headers }: ProviderRequest): PaymentMessage {
    const { webhook } = this.configured;
    const given = headers["x-sfpy-signature"] ?? "";
    // CHECK: their guide signs the bytes, their own toolkit re-encodes the message first.
    // Both are accepted; neither can be produced without the secret.
    const candidates = [raw, (() => JSON.stringify(body))()];
    if (!candidates.some((text) => sameSignature(given, createHmac("sha512", webhook).update(text).digest("hex")))) {
      throw new BadSignatureError("Wrong signature");
    }

    const event = webhookSchema.safeParse(body);
    if (!event.success) throw new BadSignatureError("Not a Safepay event");
    const { type, data = {} } = event.data;
    const outcome: PaymentOutcome = type === PAID ? "PAID" : type === FAILED ? "FAILED" : PENDING.has(type) ? "PENDING" : OUT_OF_BAND.has(type) ? "UNCLEAR" : "PENDING";
    return {
      reference: data.metadata?.order_id ?? data.tracker ?? "",
      outcome,
      decline: outcome === "FAILED" ? declineOf(data.category) : null,
      providerTxnId: data.tracker ?? null,
      amountPaisa: data.amount === undefined ? null : this.amountIn(data.amount),
      currency: data.currency ?? null,
      orderCode: null,
      raw: { type, ...plain(data) },
    };
  }

  /** Their page sends the customer back with the tracker, which we hold against the payment. */
  referenceIn({ query }: ProviderRequest): string | null {
    return query.tracker || null;
  }

  /** Asks Safepay itself, for a customer who gets back before the webhook does. */
  async confirm({ providerTxnId }: PaymentRecord): Promise<PaymentMessage | null> {
    if (!providerTxnId) return null;
    const { tracker } = reportSchema.parse(await this.ask("GET", `/reporter/api/v1/payments/${encodeURIComponent(providerTxnId)}`)).data;
    if (tracker.state !== "TRACKER_ENDED") return null;
    const total = tracker.purchase_totals?.base_amount;
    return {
      reference: "",
      outcome: "PAID",
      decline: null,
      providerTxnId: tracker.token,
      amountPaisa: total?.amount === undefined ? null : this.amountIn(total.amount),
      currency: total?.currency ?? null,
      orderCode: null,
      raw: { state: tracker.state, asked: "reporter" },
    };
  }

  /** Safepay only needs a 200 within ten seconds. */
  acknowledge(): Record<string, string> {
    return { received: "true" };
  }

  private get host(): string {
    return this.env.SAFEPAY_ENVIRONMENT === "production" ? "https://api.getsafepay.com" : "https://sandbox.api.getsafepay.com";
  }

  /** CHECK: their guide says "lowest denomination" but never says so for rupees. */
  private amountOut = (paisa: number): number => (this.env.SAFEPAY_AMOUNT_UNIT === "RUPEE" ? paisa / 100 : paisa);
  private amountIn = (amount: number): number => Math.round(this.env.SAFEPAY_AMOUNT_UNIT === "RUPEE" ? amount * 100 : amount);

  /** Nothing here reaches a log: the keys and the customer's details are in it. */
  private async ask(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const { secret } = this.configured;
    let response: Response;
    try {
      response = await this.send(`${this.host}${path}`, {
        method,
        headers: { "X-SFPY-MERCHANT-SECRET": secret, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new ProviderDownError(`Safepay did not answer ${method} ${path}`);
    }
    if (!response.ok) throw new ProviderDownError(`Safepay answered ${response.status} to ${method} ${path}`);
    try {
      return await response.json();
    } catch {
      throw new ProviderDownError(`Safepay sent something that is not an answer to ${method} ${path}`);
    }
  }
}

function sameSignature(given: string, expected: string): boolean {
  const seen = Buffer.from(given.trim().toLowerCase());
  return seen.length === expected.length && timingSafeEqual(seen, Buffer.from(expected));
}

/** Flat text for the record: no nested objects, no card details. */
function plain(data: Record<string, unknown>): Record<string, string> {
  const keep = ["tracker", "state", "amount", "currency", "category", "code", "message", "net", "fee"];
  return Object.fromEntries(keep.filter((key) => data[key] !== undefined).map((key) => [key, String(data[key])]));
}
