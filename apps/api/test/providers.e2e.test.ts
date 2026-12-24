import { createHmac, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ENV, type Env } from "../src/config/env.js";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { MapsProvider } from "../src/modules/delivery/maps.js";
import { PAYMENT_PROVIDERS, type PaymentProvider } from "../src/modules/payments/payment-provider.js";
import { EasyPaisa, easypaisaHash } from "../src/modules/payments/providers/easypaisa.js";
import { JazzCash, secureHash } from "../src/modules/payments/providers/jazzcash.js";
import { Safepay } from "../src/modules/payments/providers/safepay.js";
import { Clock } from "../src/modules/shop/clock.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * AC-3.5-2 and AC-3.5-3: each payment company, from placing an order to it being placed,
 * and what happens when the shop switches one off. Needs the PostgreSQL server.
 * Nothing here reaches a real payment company: Safepay's server is stood in for.
 */

const SALT = "test-integrity-salt";
const HASH_KEY = "test-easypaisa16";
const WEBHOOK = "test-safepay-webhook";
const TRACKER = "track_e2e-1111";
const NOON = new Date("2026-12-23T07:00:00Z");
const PHONE = "0300-1234567";

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: {
      ...{ DATABASE_URL: database.url, API_PUBLIC_URL: "https://api.example.com", STOREFRONT_URL: "https://shop.example.com" },
      ...{ JAZZCASH_MERCHANT_ID: "MC10001", JAZZCASH_PASSWORD: "p", JAZZCASH_INTEGRITY_SALT: SALT },
      ...{ EASYPAISA_STORE_ID: "12345", EASYPAISA_HASH_KEY: HASH_KEY },
      ...{ SAFEPAY_API_KEY: "sec_api", SAFEPAY_SECRET_KEY: "sec_secret", SAFEPAY_WEBHOOK_SECRET: WEBHOOK },
    },
    override: (builder) =>
      builder
        .overrideProvider(REDIS)
        .useValue(offlineRedis)
        .overrideProvider(MapsProvider)
        .useValue({ distanceKm: () => Promise.resolve(3.2) })
        .overrideProvider(Clock)
        .useValue({ now: () => NOON })
        .overrideProvider(PAYMENT_PROVIDERS)
        .useFactory({
          inject: [ENV],
          factory: (env: Env): PaymentProvider[] => [
            new JazzCash(env),
            new EasyPaisa(env),
            // Stands in for Safepay's own server, so no test leaves this machine.
            new Safepay(env, {
              fetch: ((url: string) =>
                Promise.resolve(
                  new Response(JSON.stringify(String(url).includes("passport") ? { data: "tbt" } : { data: { tracker: { token: TRACKER } } }), {
                    headers: { "content-type": "application/json" },
                  }),
                )) as unknown as typeof fetch,
            }),
          ],
        }),
  });
}, 60_000);
afterAll(async () => {
  await started.app.close();
  await database.drop();
});
beforeEach(async () => {
  await database.db.$executeRaw`TRUNCATE branches, idempotency_keys, phone_codes CASCADE`;
  await seedCatalogue(database.db);
  await database.db.shopSettings.updateMany({ data: { codCapPaisa: 10_000_000n } });
});

const post = (path: string, body: object) => request(started.server).post(`/v1${path}`).send(body);
const switchOn = (...paymentMethods: ("COD" | "JAZZCASH" | "EASYPAISA" | "CARD")[]) => database.db.shopSettings.updateMany({ data: { paymentMethods } });

async function place(paymentMethod: string) {
  const { id, basePricePaisa } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
  return post("/orders", {
    ...{ contact: { name: "Ayesha", phone: PHONE }, fulfilment: { type: "PICKUP" }, paymentMethod },
    ...{ lines: [{ productId: id, optionIds: [], qty: 1 }], reviewedTotalPaisa: Number(basePricePaisa) },
  }).set("Idempotency-Key", randomUUID());
}

const payment = (code: string) =>
  database.db.payment.findFirstOrThrow({ where: { order: { code } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
const order = (code: string) => database.db.order.findUniqueOrThrow({ where: { code } });

interface Company {
  name: string;
  method: "JAZZCASH" | "EASYPAISA" | "CARD";
  slug: string;
  step: string;
  /** What that company would send to say the money arrived, signed as they sign it. */
  tell: (reference: string, paisa: number, code: string) => { body: object; headers?: Record<string, string> };
  /** The same message, signed with a secret the company never shared with us. */
  forge: (reference: string, paisa: number, code: string) => { body: object; headers?: Record<string, string> };
}

const COMPANIES: Company[] = [
  {
    name: "JazzCash",
    method: "JAZZCASH",
    slug: "jazzcash",
    step: "FORM_POST",
    tell: (reference, paisa, code) => {
      const fields = {
        ...{ pp_TxnRefNo: reference, pp_Amount: String(paisa), pp_TxnCurrency: "PKR", pp_MerchantID: "MC10001" },
        ...{ pp_BillReference: code.replace("-", ""), pp_ResponseCode: "000", pp_RetreivalReferenceNo: "261223000001" },
      };
      return { body: { ...fields, pp_SecureHash: secureHash(fields, SALT) } };
    },
    forge: (reference, paisa, code) => ({
      body: {
        ...{ pp_TxnRefNo: reference, pp_Amount: String(paisa), pp_TxnCurrency: "PKR", pp_MerchantID: "MC10001", pp_ResponseCode: "000" },
        ...{ pp_BillReference: code.replace("-", "") },
        ...{ pp_RetreivalReferenceNo: "261223000001", pp_SecureHash: secureHash({ pp_TxnRefNo: reference }, "guessed-salt") },
      },
    }),
  },
  {
    name: "EasyPaisa",
    method: "EASYPAISA",
    slug: "easypaisa",
    step: "FORM_POST",
    tell: (reference, paisa) => {
      const fields = { orderRefNumber: reference, amount: (paisa / 100).toFixed(1), status: "0000", transactionId: "ep-1" };
      return { body: { ...fields, merchantHashedResp: easypaisaHash(fields, HASH_KEY) } };
    },
    forge: (reference, paisa) => {
      const fields = { orderRefNumber: reference, amount: (paisa / 100).toFixed(1), status: "0000", transactionId: "ep-1" };
      return { body: { ...fields, merchantHashedResp: easypaisaHash(fields, "guessed16charact") } };
    },
  },
  {
    name: "Safepay",
    method: "CARD",
    slug: "safepay",
    step: "REDIRECT",
    tell: (reference, paisa) => {
      const body = {
        type: "payment.succeeded",
        data: { tracker: TRACKER, amount: paisa, currency: "PKR", state: "TRACKER_ENDED", metadata: { order_id: reference } },
      };
      return { body, headers: { "x-sfpy-signature": createHmac("sha512", WEBHOOK).update(JSON.stringify(body)).digest("hex") } };
    },
    forge: (reference, paisa) => {
      const body = {
        type: "payment.succeeded",
        data: { tracker: TRACKER, amount: paisa, currency: "PKR", state: "TRACKER_ENDED", metadata: { order_id: reference } },
      };
      return { body, headers: { "x-sfpy-signature": createHmac("sha512", "guessed-secret").update(JSON.stringify(body)).digest("hex") } };
    },
  },
];

describe.each(COMPANIES)("AC-3.5-3 $name, from ordering to placed", ({ method, slug, step, tell, forge }) => {
  test("order, pay, placed", async () => {
    await switchOn("COD", method);
    const placed = await place(method);
    expect(placed.status).toBe(201);
    expect(placed.body.payment.next).toBe(step);

    const code = placed.body.code as string;
    const before = await order(code);
    expect([before.status, before.paymentStatus]).toEqual(["PENDING_PAYMENT", "UNPAID"]);

    const { reference, amountPaisa } = await payment(code);
    const { body, headers = {} } = tell(reference ?? "", Number(amountPaisa), code);
    const told = await post(`/webhooks/${slug}`, body).set(headers);
    expect(told.status).toBe(200);

    const after = await order(code);
    expect([after.status, after.paymentStatus]).toEqual(["PLACED", "PAID"]);
    // The same message again changes nothing, whichever company sent it.
    expect((await post(`/webhooks/${slug}`, body).set(headers)).status).toBe(200);
    expect(await database.db.payment.count({ where: { order: { code } } })).toBe(1);
  });

  test("a made-up message is refused and the order is left alone", async () => {
    await switchOn("COD", method);
    const code = ((await place(method)).body as { code: string }).code;
    const { reference, amountPaisa } = await payment(code);
    const { body, headers = {} } = forge(reference ?? "", Number(amountPaisa), code);

    // The right message, signed by somebody who does not have the company's secret.
    const told = await post(`/webhooks/${slug}`, body).set(headers);
    expect(told.status).toBe(400);
    const after = await order(code);
    expect([after.status, after.paymentStatus]).toEqual(["PENDING_PAYMENT", "UNPAID"]);
  });

  test("AC-3.5-2 switched off, it is hidden at checkout and the API refuses it", async () => {
    await switchOn("COD");
    const options = await request(started.server).get("/v1/orders/options");
    expect(options.body.paymentMethods).not.toContain(method);

    const refused = await place(method);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe("PAYMENT_METHOD_UNAVAILABLE");

    // And it cannot be slipped in later as another way to pay for an order already placed.
    await switchOn("COD", method);
    const code = ((await place(method)).body as { code: string }).code;
    await switchOn("COD");
    const switched = await post(`/orders/${code}/pay`, { phone: PHONE, paymentMethod: method });
    expect(switched.status).toBe(422);
    expect(switched.body.code).toBe("PAYMENT_METHOD_UNAVAILABLE");
  });

  test("a company with no keys set is hidden even when the shop switched it on", async () => {
    const bare = await startApp({ env: { DATABASE_URL: database.url }, override: (builder) => builder.overrideProvider(REDIS).useValue(offlineRedis) });
    try {
      await switchOn("COD", method);
      const options = await request(bare.server).get("/v1/orders/options");
      expect(options.body.paymentMethods).toEqual(["COD"]);
    } finally {
      await bare.app.close();
    }
  });
});

describe("paying another way after one did not work", () => {
  test("a refused payment can be paid again with a different company", async () => {
    await switchOn("COD", "JAZZCASH", "CARD");
    const code = ((await place("JAZZCASH")).body as { code: string }).code;
    const { reference, amountPaisa } = await payment(code);

    const fields = { ...{ pp_TxnRefNo: reference ?? "", pp_Amount: String(amountPaisa), pp_ResponseCode: "199" }, ...{ pp_MerchantID: "MC10001", pp_BillReference: code.replace("-", "") } };
    await post("/webhooks/jazzcash", { ...fields, pp_SecureHash: secureHash(fields, SALT) });
    const failed = await payment(code);
    expect([failed.status, failed.declineReason]).toEqual(["FAILED", "NO_MONEY"]);

    // The customer is told why, in words rather than a code.
    const receipt = await post(`/orders/${code}/receipt`, { phone: PHONE });
    expect(receipt.body.declineMessage).toBe("There was not enough money in the account.");

    const again = await post(`/orders/${code}/pay`, { phone: PHONE, paymentMethod: "CARD" });
    expect(again.status).toBe(200);
    expect(again.body.payment.next).toBe("REDIRECT");
    const moved = await order(code);
    expect([moved.paymentMethod, moved.paymentStatus]).toEqual(["CARD", "UNPAID"]);
    // Safepay's own id for the new try is kept, so asking again opens no second payment.
    expect((await payment(code)).providerTxnId).toBe(TRACKER);
  });
});

describe("a payment company that is not answering", () => {
  test("the order is kept and the customer is told plainly", async () => {
    const down = await startApp({
      env: {
        ...{ DATABASE_URL: database.url, API_PUBLIC_URL: "https://api.example.com", STOREFRONT_URL: "https://shop.example.com" },
        ...{ SAFEPAY_API_KEY: "sec_api", SAFEPAY_SECRET_KEY: "sec_secret", SAFEPAY_WEBHOOK_SECRET: WEBHOOK },
      },
      override: (builder) =>
        builder
          .overrideProvider(REDIS)
          .useValue(offlineRedis)
          .overrideProvider(Clock)
          .useValue({ now: () => NOON })
          .overrideProvider(PAYMENT_PROVIDERS)
          .useFactory({
            inject: [ENV],
            factory: (env: Env): PaymentProvider[] => [
              new Safepay(env, { fetch: (() => Promise.reject(new Error("no network"))) as unknown as typeof fetch }),
            ],
          }),
    });
    try {
      await switchOn("COD", "CARD");
      const { id, basePricePaisa } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
      const order = {
        ...{ contact: { name: "Ayesha", phone: PHONE }, fulfilment: { type: "PICKUP" }, paymentMethod: "CARD" },
        ...{ lines: [{ productId: id, optionIds: [], qty: 1 }], reviewedTotalPaisa: Number(basePricePaisa) },
      };
      // The order is saved, and its own page offers the payment again.
      const placed = await request(down.server).post("/v1/orders").send(order).set("Idempotency-Key", randomUUID());
      expect(placed.status).toBe(201);
      expect(placed.body.payment).toEqual({ next: "LATER" });

      const again = await request(down.server).post(`/v1/orders/${placed.body.code}/pay`).send({ phone: PHONE });
      expect(again.status).toBe(503);
      expect(again.body.code).toBe("PAYMENT_PROVIDER_DOWN");
      expect(again.body.detail).toContain("another way to pay");
    } finally {
      await down.app.close();
    }
  });
});
