import { createCipheriv, createDecipheriv, randomInt, timingSafeEqual } from "node:crypto";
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
 * EasyPaisa's "Easypay" hosted page: the browser posts a signed form, and EasyPaisa
 * sends the customer back to us with the result.
 *
 * WARNING. EasyPaisa publishes nothing openly, and the public versions of this
 * disagree with each other on how a message is signed, on the amount, and on how to
 * tell a real answer from a made-up one. What is below follows the two that agree, but
 * every point marked CHECK has to be confirmed against the merchant pack EasyPaisa
 * gives you, and tried in their test shop, before this takes real money.
 *
 * Where the answer is not signed, nothing is believed: the payment is left alone and a
 * person is told. That is the safe way to be wrong.
 */

const ONE_DECIMAL = 1;
/** CHECK: 0000 is the only code every source agrees on. */
const OUTCOMES: Record<string, PaymentOutcome> = { "0000": "PAID", "0": "PAID", "0001": "PENDING" };

/** CHECK: from public plugins, not from EasyPaisa. */
const DECLINES: Record<string, DeclineReason> = {
  "0002": "NO_MONEY",
  "0005": "STOPPED_BY_BANK",
  "0012": "WRONG_DETAILS",
  "0013": "LIMIT_REACHED",
  "-27": "WRONG_DETAILS",
  "-01": "PROVIDER_DOWN",
};
const declineOf = declineFrom(DECLINES);

type Fields = Record<string, string>;

/** The fields EasyPaisa's answer may carry, under either of the names in use. */
const ANSWER = {
  reference: ["orderRefNumber", "orderRefNum"],
  code: ["status", "responseCode"],
  amount: ["amount", "transactionAmount"],
  txn: ["transactionId", "paymentToken", "auth_token"],
  signature: ["merchantHashedResp", "hashedResponse", "merchantHashedReq"],
} as const;

const firstOf = (fields: Fields, names: readonly string[]): string | undefined => names.map((name) => fields[name]).find((value) => value);

/**
 * AES-128-ECB of every filled-in field, by name, as "key=value" joined with "&",
 * then base64. The key is the 16-character hash key from the merchant portal.
 */
export function easypaisaHash(fields: Fields, key: string): string {
  const pairs = Object.keys(fields)
    .filter((name) => fields[name] !== "" && fields[name] !== undefined)
    .sort()
    .map((name) => `${name}=${fields[name]}`)
    .join("&");
  const cipher = createCipheriv("aes-128-ecb", Buffer.from(key, "latin1"), null);
  return Buffer.concat([cipher.update(pairs, "latin1"), cipher.final()]).toString("base64");
}

/** CHECK: that EasyPaisa signs its answers back the same way, over the same fields. */
function signedBack(fields: Fields, key: string): boolean {
  const given = firstOf(fields, ANSWER.signature);
  if (!given) return false;
  const rest = Object.fromEntries(Object.entries(fields).filter(([name]) => !ANSWER.signature.includes(name as never)));
  const expected = Buffer.from(easypaisaHash(rest, key));
  const seen = Buffer.from(given);
  return seen.length === expected.length && timingSafeEqual(seen, expected);
}

/** yyyyMMdd HHmmss in Pakistan, which is always UTC+5. */
export function easypaisaStamp(time: Date): string {
  const digits = new Date(time.getTime() + 5 * 3_600_000).toISOString().replace(/\D/g, "");
  return `${digits.slice(0, 8)} ${digits.slice(8, 14)}`;
}

const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export class EasyPaisa implements PaymentProvider {
  readonly method = "EASYPAISA";
  readonly slug = "easypaisa";
  private readonly keys: { storeId: string; hashKey: string; postBackUrl: string } | null;

  constructor(private readonly env: Env) {
    const { EASYPAISA_STORE_ID: storeId, EASYPAISA_HASH_KEY: hashKey, API_PUBLIC_URL: api } = env;
    this.keys = storeId && hashKey && api ? { storeId, hashKey, postBackUrl: `${api}/v1/payments/easypaisa/return` } : null;
  }

  get ready(): boolean {
    return this.keys !== null;
  }

  private get configured() {
    if (!this.keys) throw new Error("EasyPaisa is not set up");
    return this.keys;
  }

  /** CHECK: the length and the characters EasyPaisa allows. Letters and digits are safe everywhere. */
  newReference(now: Date): string {
    const random = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    return `E${easypaisaStamp(now).replace(" ", "")}${random}`;
  }

  /** Nothing is asked of EasyPaisa here: the browser carries the whole signed form. */
  start({ reference, amountPaisa, expiresAt }: PaymentAttempt): Promise<StartedPayment> {
    const { storeId, hashKey, postBackUrl } = this.configured;
    const fields: Fields = {
      storeId,
      // CHECK: rupees with one decimal place, not paisa, in every public version.
      amount: (amountPaisa / 100).toFixed(ONE_DECIMAL),
      postBackURL: postBackUrl,
      orderRefNum: reference,
      expiryDate: easypaisaStamp(expiresAt),
      merchantPaymentMethod: "",
      paymentMethod: "InitialRequest",
      emailAddr: "",
      mobileNum: "",
      autoRedirect: "1",
    };
    return Promise.resolve({ step: { next: "FORM_POST", url: this.env.EASYPAISA_CHECKOUT_URL, fields: { ...fields, merchantHashedReq: easypaisaHash(fields, hashKey) } } });
  }

  read({ body }: ProviderRequest): PaymentMessage {
    const { hashKey } = this.configured;
    const fields = flatten(body);
    const reference = firstOf(fields, ANSWER.reference) ?? "";
    const code = firstOf(fields, ANSWER.code);
    const amount = firstOf(fields, ANSWER.amount) ?? "";

    // An answer that carries a signature must have the right one, or it is a forgery.
    // An answer with none is not refused, but nothing is believed from it either.
    const trusted = signedBack(fields, hashKey);
    if (!trusted && firstOf(fields, ANSWER.signature)) throw new BadSignatureError("Wrong signature");
    const outcome: PaymentOutcome = !trusted ? "UNCLEAR" : (OUTCOMES[code ?? ""] ?? (code ? "FAILED" : "UNCLEAR"));

    return {
      reference,
      outcome,
      decline: outcome === "FAILED" ? declineOf(code) : null,
      providerTxnId: firstOf(fields, ANSWER.txn) ?? null,
      // Rupees on the way out, so paisa on the way back in.
      amountPaisa: /^\d{1,13}(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : null,
      currency: amount ? "PKR" : null,
      orderCode: null,
      raw: Object.fromEntries(Object.entries(fields).filter(([name]) => !/hash|token|cnic|mobile/i.test(name))),
    };
  }

  referenceIn({ body, query }: ProviderRequest): string | null {
    const fields = { ...query, ...flatten(body) };
    return firstOf(fields, ANSWER.reference) ?? null;
  }

  /** EasyPaisa reads the browser's own redirect, so there is nothing to send back. */
  acknowledge(): Record<string, string> {
    return {};
  }
}

const MAX_FIELDS = 60;

function flatten(body: unknown): Fields {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return {};
  const entries = Object.entries(body as Record<string, unknown>).slice(0, MAX_FIELDS);
  return Object.fromEntries(entries.filter(([, value]) => typeof value === "string" || typeof value === "number").map(([name, value]) => [name, String(value)]));
}

/** Only for the tests and for trying things out: the other side of the signature. */
export function easypaisaUnhash(hash: string, key: string): string {
  const decipher = createDecipheriv("aes-128-ecb", Buffer.from(key, "latin1"), null);
  return Buffer.concat([decipher.update(Buffer.from(hash, "base64")), decipher.final()]).toString("latin1");
}
