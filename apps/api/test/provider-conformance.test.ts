import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { type Env, parseEnv } from "../src/config/env.js";
import { BadSignatureError, type PaymentAttempt, type PaymentProvider, type ProviderRequest } from "../src/modules/payments/payment-provider.js";
import { EasyPaisa, easypaisaHash } from "../src/modules/payments/providers/easypaisa.js";
import { paymentProviders } from "../src/modules/payments/providers/index.js";
import { JazzCash, secureHash } from "../src/modules/payments/providers/jazzcash.js";
import { Safepay } from "../src/modules/payments/providers/safepay.js";
import { decide } from "../src/modules/payments/settle.js";
import { variables } from "./support.js";

/**
 * The rules every payment company must obey, whoever they are. A new company is added
 * to the list at the bottom, and has to pass all of this before it may take money.
 */

const SALT = "jazzcash-integrity-salt";
const HASH_KEY = "easypaisa16chars";
const WEBHOOK = "safepay-webhook-secret";

const env: Env = parseEnv({
  ...variables,
  ...{ API_PUBLIC_URL: "https://api.example.com", STOREFRONT_URL: "https://shop.example.com" },
  ...{ JAZZCASH_MERCHANT_ID: "MC1", JAZZCASH_PASSWORD: "jazz-password", JAZZCASH_INTEGRITY_SALT: SALT },
  ...{ EASYPAISA_STORE_ID: "12345", EASYPAISA_HASH_KEY: HASH_KEY },
  ...{ SAFEPAY_API_KEY: "sec_api", SAFEPAY_SECRET_KEY: "sec_secret", SAFEPAY_WEBHOOK_SECRET: WEBHOOK },
});

const ATTEMPT: Omit<PaymentAttempt, "reference"> = {
  orderCode: "SC-7KQ2MX",
  amountPaisa: 665_000,
  startedAt: new Date("2026-12-23T07:00:00Z"),
  expiresAt: new Date("2026-12-23T07:30:00Z"),
  providerTxnId: null,
};

/** Sends back whatever the company would say, so a test never touches the network. */
const stubFetch = (answers: Record<string, unknown>): typeof fetch =>
  ((url: string) => {
    const match = Object.keys(answers).find((path) => String(url).includes(path));
    if (!match) throw new Error(`Nothing stubbed for ${String(url)}`);
    return Promise.resolve(new Response(JSON.stringify(answers[match]), { headers: { "content-type": "application/json" } }));
  }) as unknown as typeof fetch;

const TRACKER = "track_1111-2222";
const safepayAnswers = {
  "/order/payments/v3/": { data: { tracker: { token: TRACKER } } },
  "/client/passport/v1/token": { data: "tbt-token" },
};

interface Case {
  name: string;
  provider: PaymentProvider;
  step: "FORM_POST" | "REDIRECT";
  /** A message saying the payment went through, signed the way that company signs. */
  paid: (attempt: PaymentAttempt, change?: { amountPaisa?: number }) => ProviderRequest;
  /** The same message, signed with a secret the company does not share with us. */
  forged: (attempt: PaymentAttempt) => ProviderRequest;
  /** A message saying it did not go through, with that company's own code for "no money". */
  refused: (attempt: PaymentAttempt) => ProviderRequest;
}

const request = (body: object, extra: Partial<ProviderRequest> = {}): ProviderRequest => ({
  body,
  query: {},
  headers: {},
  raw: JSON.stringify(body),
  ...extra,
});

const jazzcash = new JazzCash(env);
const easypaisa = new EasyPaisa(env);
/** Never the real Safepay: no test may leave this machine. */
const safepay = new Safepay(env, { fetch: stubFetch(safepayAnswers) });

test("every company the shop can use is in the list below, and so is tested here", () => {
  const tested = [jazzcash, easypaisa, safepay].map((provider) => provider.slug).sort();
  expect(paymentProviders(env).map((provider) => provider.slug).sort()).toEqual(tested);
});

const jazzcashMessage = (fields: Record<string, string>, salt = SALT) => request({ ...fields, pp_SecureHash: secureHash(fields, salt) });

const easypaisaMessage = (fields: Record<string, string>, key = HASH_KEY) => request({ ...fields, merchantHashedResp: easypaisaHash(fields, key) });

const safepayMessage = (type: string, data: object, secret = WEBHOOK) => {
  const body = { type, data };
  const raw = JSON.stringify(body);
  return request(body, { raw, headers: { "x-sfpy-signature": createHmac("sha512", secret).update(raw).digest("hex") } });
};

const CASES: Case[] = [
  {
    name: "JazzCash",
    provider: jazzcash,
    step: "FORM_POST",
    paid: ({ reference, amountPaisa }, change) =>
      jazzcashMessage({
        ...{ pp_TxnRefNo: reference, pp_Amount: String(change?.amountPaisa ?? amountPaisa), pp_TxnCurrency: "PKR" },
        ...{ pp_BillReference: "SC7KQ2MX", pp_ResponseCode: "000", pp_RetreivalReferenceNo: "rrn-1", pp_MerchantID: "MC1" },
      }),
    forged: ({ reference, amountPaisa }) =>
      jazzcashMessage({ pp_TxnRefNo: reference, pp_Amount: String(amountPaisa), pp_ResponseCode: "000" }, "guessed-salt"),
    refused: ({ reference, amountPaisa }) =>
      jazzcashMessage({ pp_TxnRefNo: reference, pp_Amount: String(amountPaisa), pp_ResponseCode: "199", pp_MerchantID: "MC1" }),
  },
  {
    name: "EasyPaisa",
    provider: easypaisa,
    step: "FORM_POST",
    paid: ({ reference, amountPaisa }, change) =>
      easypaisaMessage({
        orderRefNumber: reference,
        amount: ((change?.amountPaisa ?? amountPaisa) / 100).toFixed(1),
        status: "0000",
        transactionId: "txn-1",
      }),
    forged: ({ reference }) => easypaisaMessage({ orderRefNumber: reference, status: "0000" }, "wrong16character"),
    refused: ({ reference, amountPaisa }) =>
      easypaisaMessage({ orderRefNumber: reference, amount: (amountPaisa / 100).toFixed(1), status: "0002", transactionId: "txn-2" }),
  },
  {
    name: "Safepay",
    provider: safepay,
    step: "REDIRECT",
    paid: ({ reference, amountPaisa }, change) =>
      safepayMessage("payment.succeeded", {
        ...{ tracker: TRACKER, amount: change?.amountPaisa ?? amountPaisa, currency: "PKR", state: "TRACKER_ENDED" },
        metadata: { order_id: reference },
      }),
    forged: ({ reference }) =>
      safepayMessage("payment.succeeded", { tracker: TRACKER, metadata: { order_id: reference } }, "guessed-webhook-secret"),
    refused: ({ reference }) =>
      safepayMessage("payment.failed", {
        ...{ tracker: TRACKER, state: "TRACKER_ENROLLED", category: "INSUFFICIENT_FUNDS", code: 403, message: "no funds" },
        metadata: { order_id: reference },
      }),
  },
];

/** The payment row as the service would have written it, with nothing sent anywhere. */
const open = (provider: PaymentProvider) => ({ attempt: { ...ATTEMPT, reference: provider.newReference(ATTEMPT.startedAt) } });

describe.each(CASES)("AC-3.5-1 $name follows the rules every payment company must", ({ provider, step, paid, forged, refused }) => {
  test("stays switched off until its keys are set", () => {
    const sameButBare = paymentProviders(parseEnv(variables)).find((candidate) => candidate.method === provider.method);
    expect([provider.ready, sameButBare?.ready]).toEqual([true, false]);
  });

  test("its name and our own reference are safe in a web address and in a form", () => {
    expect(provider.slug).toMatch(/^[a-z]+$/);
    const reference = provider.newReference(ATTEMPT.startedAt);
    expect(reference).toMatch(/^[\w-]{6,48}$/);
    expect(provider.newReference(ATTEMPT.startedAt)).not.toBe(reference);
  });

  test("starting a payment gives a step of the right shape, for one payment only", async () => {
    const { attempt } = open(provider);
    const { step: made, providerTxnId } = await provider.start({ ...attempt, providerTxnId: TRACKER });
    expect(made.next).toBe(step);
    // The step must lead to this payment and no other, by our name for it or theirs.
    const text = JSON.stringify(made);
    expect(text.includes(attempt.reference) || (providerTxnId !== undefined && text.includes(providerTxnId))).toBe(true);
    if (made.next === "FORM_POST") {
      expect(made.url).toMatch(/^https:\/\//);
      // Every value is text, or a browser form cannot carry it.
      for (const value of Object.values(made.fields)) expect(typeof value).toBe("string");
    }
  });

  test("a good signature passes, and says what it is worth", async () => {
    const { attempt } = open(provider);
    const message = provider.read(paid(attempt));
    expect(message.outcome).toBe("PAID");
    expect(message.reference).toBe(attempt.reference);
    expect(message.amountPaisa).toBe(attempt.amountPaisa);
    expect(message.providerTxnId).toBeTruthy();
    await expect(Promise.resolve(message.raw)).resolves.toBeTypeOf("object");
  });

  test("a bad signature fails, and so does an empty message", () => {
    const { attempt } = open(provider);
    for (const bad of [forged(attempt), request({}), request({ junk: true })]) {
      let refusedIt = false;
      try {
        refusedIt = provider.read(bad).outcome === "UNCLEAR";
      } catch (error) {
        refusedIt = error instanceof BadSignatureError;
      }
      expect(refusedIt, "nothing unsigned may count as paid").toBe(true);
    }
  });

  test("the same message twice is one payment, not two", () => {
    const { attempt } = open(provider);
    const message = provider.read(paid(attempt));
    const again = provider.read(paid(attempt));
    expect({ ...again, raw: null }).toEqual({ ...message, raw: null });

    const order = { code: "SC-7KQ2MX", status: "PENDING_PAYMENT", paymentStatus: "UNPAID" } as const;
    const payment = { status: "UNPAID", amountPaisa: attempt.amountPaisa } as const;
    expect(decide(message, { payment, order, transactionUsed: false }).do).toBe("PAY");
    // Second time round the payment is settled, so nothing happens again.
    expect(decide(again, { payment: { ...payment, status: "PAID" }, order, transactionUsed: false }).do).toBe("NOTHING");
  });

  test("a wrong amount is caught and never becomes an order", () => {
    const { attempt } = open(provider);
    const message = provider.read(paid(attempt, { amountPaisa: 100 }));
    expect(message.amountPaisa).toBe(100);
    const decision = decide(message, {
      payment: { status: "UNPAID", amountPaisa: attempt.amountPaisa },
      order: { code: "SC-7KQ2MX", status: "PENDING_PAYMENT", paymentStatus: "UNPAID" },
      transactionUsed: false,
    });
    expect(decision).toEqual({ do: "FLAG", reason: "AMOUNT_MISMATCH" });
  });

  test("a refusal is reported with a reason a customer can understand", () => {
    const { attempt } = open(provider);
    const message = provider.read(refused(attempt));
    expect(message.outcome).toBe("FAILED");
    expect(message.decline).toBe("NO_MONEY");
  });

  test("nothing it keeps about a payment holds a secret or a card number", () => {
    const { attempt } = open(provider);
    const kept = JSON.stringify(provider.read(paid(attempt)).raw);
    for (const secret of [SALT, HASH_KEY, WEBHOOK, "jazz-password", "sec_secret"]) expect(kept).not.toContain(secret);
    expect(kept).not.toMatch(/cnic|password|card|cvv/i);
  });
});

describe("the companies that call out to their own servers", () => {
  test("Safepay opens one payment and sends the customer to it", async () => {
    const safepayWithStub: PaymentProvider = new Safepay({ ...env, SAFEPAY_CHECKOUT_URL: undefined }, { fetch: stubFetch(safepayAnswers) });
    const reference = safepayWithStub.newReference(ATTEMPT.startedAt);
    const { step, providerTxnId } = await safepayWithStub.start({ ...ATTEMPT, reference });
    expect(providerTxnId).toBe(TRACKER);
    expect(step.next === "REDIRECT" && step.url).toContain(`tracker=${TRACKER}`);
    expect(step.next === "REDIRECT" && step.url).toContain("sandbox.api.getsafepay.com");

    // Asked again for the same payment, it reuses the one it already opened.
    const { providerTxnId: same } = await safepayWithStub.start({ ...ATTEMPT, reference, providerTxnId: TRACKER });
    expect(same).toBe(TRACKER);
  });

  test("Safepay says so when its own server is unreachable", async () => {
    const broken: PaymentProvider = new Safepay(env, { fetch: (() => Promise.reject(new Error("no network"))) as unknown as typeof fetch });
    await expect(broken.start({ ...ATTEMPT, reference: broken.newReference(ATTEMPT.startedAt) })).rejects.toThrow(
      expect.objectContaining({ name: "ProviderDownError" }),
    );
  });
});
