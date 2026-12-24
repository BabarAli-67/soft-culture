import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Env } from "../../../config/env.js";
import {
  BadSignatureError,
  type DeclineReason,
  type PaymentAttempt,
  type PaymentMessage,
  type PaymentOutcome,
  type PaymentProvider,
  type ProviderRequest,
  type StartedPayment,
} from "../payment-provider.js";
import { declineFrom } from "./decline.js";

/**
 * JazzCash hosted checkout ("page redirection", version 1.1): the browser posts a
 * signed form to JazzCash, and JazzCash posts a signed result back.
 *
 * JazzCash's own guide could not be opened when this was written. The signature
 * and fields follow several public integrations that agree with each other. Try it
 * with test keys, and read the guide for the points marked CHECK, before going live.
 */

type Fields = Record<string, string>;

/**
 * HMAC-SHA256, keyed with the integrity salt, over the salt and then every filled-in
 * "pp" field in order of its name, joined by "&".
 */
export function secureHash(fields: Fields, salt: string): string {
  const values = Object.keys(fields)
    .filter((name) => name.toLowerCase().startsWith("pp") && name !== "pp_SecureHash" && fields[name] !== "")
    .sort()
    .map((name) => fields[name]);
  return createHmac("sha256", Buffer.from(salt, "latin1"))
    .update(Buffer.from([salt, ...values].join("&"), "latin1"))
    .digest("hex")
    .toUpperCase();
}

const HEX_64 = /^[0-9A-F]{64}$/;

function sameHash(given: string, expected: string): boolean {
  const hash = given.toUpperCase();
  return HEX_64.test(hash) && timingSafeEqual(Buffer.from(hash), Buffer.from(expected));
}

/** JazzCash writes times as yyyyMMddHHmmss in Pakistan, which is always UTC+5. */
export const karachiStamp = (time: Date): string =>
  new Date(time.getTime() + 5 * 3_600_000).toISOString().replace(/\D/g, "").slice(0, 14);

const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * CHECK: sources disagree on 121. Some say paid, one says still being processed. Until
 * JazzCash confirms it, 121 places no order and raises an alert instead.
 */
const OUTCOMES: Record<string, PaymentOutcome> = { "000": "PAID", "121": "UNCLEAR", "124": "PENDING", "157": "PENDING" };

/** CHECK: from public integrations, not from JazzCash. Anything unlisted reads as "it did not go through". */
const DECLINES: Record<string, DeclineReason> = {
  "111": "NO_MONEY",
  "115": "NO_MONEY",
  "199": "NO_MONEY",
  "198": "STOPPED_BY_BANK",
  "200": "WRONG_DETAILS",
  "210": "WRONG_DETAILS",
  "197": "EXPIRED",
  "400": "STOPPED_BY_BANK",
  "401": "STOPPED_BY_CUSTOMER",
  "999": "PROVIDER_DOWN",
  "09": "PROVIDER_DOWN",
};
const declineOf = declineFrom(DECLINES);

const SENSITIVE = /password|cnic|card|cvv/i;
const MAX_FIELDS = 100;

/** Accepts a form or JSON. Lists and nested values are never part of a real message. */
function flatten(body: unknown): Fields {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new BadSignatureError("Not a set of fields");
  const entries = Object.entries(body as Record<string, unknown>);
  if (entries.length > MAX_FIELDS) throw new BadSignatureError("Too many fields");
  return Object.fromEntries(
    entries.map(([name, value]) => {
      if (value === null) return [name, ""];
      if (typeof value !== "string" && typeof value !== "number") throw new BadSignatureError("A field is not text");
      return [name, String(value)];
    }),
  );
}

export class JazzCash implements PaymentProvider {
  readonly method = "JAZZCASH";
  readonly slug = "jazzcash";
  private readonly keys: { merchantId: string; password: string; salt: string; returnUrl: string } | null;

  constructor(private readonly env: Env) {
    const { JAZZCASH_MERCHANT_ID: merchantId, JAZZCASH_PASSWORD: password, JAZZCASH_INTEGRITY_SALT: salt, API_PUBLIC_URL: api } = env;
    this.keys = merchantId && password && salt && api ? { merchantId, password, salt, returnUrl: `${api}/v1/payments/jazzcash/return` } : null;
  }

  get ready(): boolean {
    return this.keys !== null;
  }

  private get configured() {
    if (!this.keys) throw new Error("JazzCash is not set up");
    return this.keys;
  }

  /** At most 20 letters and digits: "T", the time to the second, and five random characters. */
  newReference(now: Date): string {
    const random = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    return `T${karachiStamp(now)}${random}`;
  }

  /** Nothing is asked of JazzCash here: the browser takes the whole signed form to them. */
  start({ reference, orderCode, amountPaisa, startedAt, expiresAt }: PaymentAttempt): Promise<StartedPayment> {
    const { merchantId, password, salt, returnUrl } = this.configured;
    const code = orderCode.replace("-", "");
    const fields: Fields = {
      pp_Version: "1.1",
      // Empty lets the customer choose between the wallet, a card and a shop voucher.
      pp_TxnType: "",
      pp_Language: "EN",
      pp_MerchantID: merchantId,
      pp_SubMerchantID: "",
      // JazzCash's version 1.1 form asks for this in the browser. The salt is what
      // protects a payment, and it never leaves the server.
      pp_Password: password,
      pp_BankID: "",
      pp_ProductID: "",
      pp_TxnRefNo: reference,
      pp_Amount: String(amountPaisa),
      pp_TxnCurrency: "PKR",
      pp_TxnDateTime: karachiStamp(startedAt),
      pp_BillReference: code,
      pp_Description: `Order ${code}`,
      pp_TxnExpiryDateTime: karachiStamp(expiresAt),
      pp_ReturnURL: returnUrl,
    };
    const step = { next: "FORM_POST", url: this.env.JAZZCASH_CHECKOUT_URL, fields: { ...fields, pp_SecureHash: secureHash(fields, salt) } } as const;
    return Promise.resolve({ step });
  }

  read({ body }: ProviderRequest): PaymentMessage {
    const { salt, merchantId } = this.configured;
    const fields = flatten(body);
    if (!sameHash(fields.pp_SecureHash ?? "", secureHash(fields, salt))) throw new BadSignatureError("Wrong signature");
    if (fields.pp_MerchantID && fields.pp_MerchantID !== merchantId) throw new BadSignatureError("Another merchant's message");

    // The hash covers only fields that start with "pp", so nothing else is read or kept.
    const signed = Object.entries(fields).filter(([name]) => name.toLowerCase().startsWith("pp"));
    const reference = fields.pp_TxnRefNo ?? "";
    const amount = fields.pp_Amount ?? "";
    const bill = fields.pp_BillReference ?? "";
    // JazzCash always sends the order's own code back. A message that says the money
    // arrived without one does not add up, so a person looks at it.
    const said = OUTCOMES[fields.pp_ResponseCode ?? ""] ?? (fields.pp_ResponseCode ? "FAILED" : "UNCLEAR");
    const outcome = said === "PAID" && !bill ? "UNCLEAR" : said;
    return {
      reference,
      decline: outcome === "FAILED" ? declineOf(fields.pp_ResponseCode) : null,
      outcome,
      // CHECK: "Retreival" is how the public integrations spell it.
      providerTxnId: fields.pp_RetreivalReferenceNo || fields.pp_RetrievalReferenceNo || reference || null,
      amountPaisa: /^\d{1,15}$/.test(amount) ? Number(amount) : null,
      currency: fields.pp_TxnCurrency || null,
      orderCode: bill ? bill.replace(/^SC-?/, "SC-") : null,
      raw: Object.fromEntries(signed.filter(([name]) => !SENSITIVE.test(name))),
    };
  }

  /** JazzCash sends the browser back with the same signed form, so the reference is in it. */
  referenceIn({ body }: ProviderRequest): string | null {
    const reference = (body as { pp_TxnRefNo?: unknown } | null)?.pp_TxnRefNo;
    return typeof reference === "string" && reference ? reference : null;
  }

  /** CHECK: the exact reply JazzCash expects. This is the one a public integration sends. */
  acknowledge(): Fields {
    const reply = { pp_ResponseCode: "000", pp_ResponseMessage: "Received" };
    return { ...reply, pp_SecureHash: secureHash(reply, this.configured.salt) };
  }
}
