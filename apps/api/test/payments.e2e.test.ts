import { randomUUID } from "node:crypto";
import { orderReceiptResponseSchema } from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { MapsProvider } from "../src/modules/delivery/maps.js";
import { OrderEvents, type OrderPlaced } from "../src/modules/orders/order.events.js";
import { CodeSender } from "../src/modules/payments/code-sender.js";
import { secureHash } from "../src/modules/payments/providers/jazzcash.js";
import { UnpaidOrdersJob } from "../src/modules/payments/unpaid-orders.job.js";
import { Clock } from "../src/modules/shop/clock.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/** Paying for an order. Needs the PostgreSQL server in infra/docker-compose.yml. */

const SALT = "test-integrity-salt";
const PASSWORD = "test-jazzcash-password";
const NOON = new Date("2026-12-23T07:00:00Z");
const MINUTE = 60_000;
const PHONE = "0300-1234567";

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date;
let sent: { phone: string; code: string }[];
let senderWorks: boolean;
let placed: OrderPlaced[];
/** Where this test's part of the log begins. */
let logStart: number;

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: {
      ...{ DATABASE_URL: database.url, API_PUBLIC_URL: "https://api.example.com", STOREFRONT_URL: "https://shop.example.com" },
      ...{ JAZZCASH_MERCHANT_ID: "MC10001", JAZZCASH_PASSWORD: PASSWORD, JAZZCASH_INTEGRITY_SALT: SALT },
    },
    override: (builder) =>
      builder
        .overrideProvider(REDIS)
        .useValue(offlineRedis)
        .overrideProvider(MapsProvider)
        .useValue({ distanceKm: () => Promise.resolve(3.2) })
        .overrideProvider(CodeSender)
        .useValue({
          send: (phone: string, code: string) => {
            if (!senderWorks) return Promise.reject(new Error("down"));
            sent.push({ phone, code });
            return Promise.resolve();
          },
        })
        .overrideProvider(Clock)
        .useValue({ now: () => now }),
  });
  started.app.get(OrderEvents).on("order.placed", (event) => placed.push(event));
}, 60_000);
afterAll(async () => {
  await started.app.close();
  await database.drop();
});
beforeEach(async () => {
  [now, sent, senderWorks, placed, logStart] = [NOON, [], true, [], started.logs.text.length];
  await database.db.$executeRaw`TRUNCATE branches, idempotency_keys, phone_codes CASCADE`;
  await seedCatalogue(database.db);
  await database.db.shopSettings.updateMany({ data: { paymentMethods: ["COD", "JAZZCASH"] } });
});

const later = (minutes: number) => (now = new Date(NOON.getTime() + minutes * MINUTE));
const logs = () => started.logs.text.slice(logStart);
const post = (path: string, body: object) => request(started.server).post(`/v1${path}`).send(body);

async function body(paymentMethod: string, change: object = {}) {
  const { id, basePricePaisa } = await database.db.product.findFirstOrThrow({ where: { slug: "guji-natural" } });
  return {
    ...{ contact: { name: "Ayesha", phone: PHONE }, fulfilment: { type: "PICKUP" }, paymentMethod },
    ...{ lines: [{ productId: id, optionIds: [], qty: 1 }], reviewedTotalPaisa: Number(basePricePaisa) },
    ...change,
  };
}
const place = (order: object, key: string = randomUUID()) => post("/orders", order).set("Idempotency-Key", key);

type Fields = Record<string, string>;

/** An order waiting for JazzCash, and the form its customer was given. */
async function online() {
  const response = await place(await body("JAZZCASH"));
  expect(response.status).toBe(201);
  return { code: response.body.code as string, form: response.body.payment.fields as Fields, step: response.body.payment as object };
}

/** What JazzCash would send back for this form, signed with the shared salt. */
function message(form: Fields, change: Fields = {}, salt = SALT): Fields {
  const fields: Fields = {
    ...{ pp_Version: "1.1", pp_Language: "EN", pp_MerchantID: "MC10001", pp_TxnType: "MWALLET" },
    ...{ pp_TxnRefNo: form.pp_TxnRefNo ?? "", pp_Amount: form.pp_Amount ?? "", pp_TxnCurrency: "PKR", pp_BillReference: form.pp_BillReference ?? "" },
    ...{ pp_ResponseCode: "000", pp_ResponseMessage: "Thank you for using JazzCash", pp_RetreivalReferenceNo: "261223000001" },
    ...{ pp_MobileNumber: "03001234567", pp_CNIC: "345678", pp_BankID: "" },
    ...change,
  };
  return { ...fields, pp_SecureHash: secureHash(fields, salt) };
}
const webhook = (fields: object) => post("/webhooks/jazzcash", fields);

const state = async (code: string) => {
  const order = await database.db.order.findUniqueOrThrow({
    where: { code },
    include: { payments: { orderBy: { createdAt: "asc" } }, history: { orderBy: { at: "asc" } } },
  });
  return { status: order.status, paid: order.paymentStatus, payments: order.payments, moves: order.history.map(({ to }) => to), order };
};

describe("starting a JazzCash payment", () => {
  test("the form has the server's amount and a valid signature, and the payment is on record", async () => {
    const { code, form, step } = await online();
    expect(step).toMatchObject({ next: "FORM_POST", url: expect.stringContaining("https://sandbox.jazzcash.com.pk/") as string });
    const { order, payments } = await state(code);
    expect(form).toMatchObject({
      ...{ pp_Amount: String(order.totalPaisa), pp_TxnCurrency: "PKR", pp_BillReference: code.replace("-", "") },
      // Noon in Karachi, and half an hour to pay.
      ...{ pp_TxnDateTime: "20261223120000", pp_TxnExpiryDateTime: "20261223123000" },
      pp_ReturnURL: "https://api.example.com/v1/payments/jazzcash/return",
    });
    expect(form.pp_TxnRefNo).toMatch(/^T20261223120000[0-9A-Z]{5}$/);
    expect(form.pp_SecureHash).toBe(secureHash(form, SALT));
    expect(payments).toMatchObject([{ provider: "JAZZCASH", status: "UNPAID", amountPaisa: order.totalPaisa, reference: form.pp_TxnRefNo }]);
    expect(placed).toEqual([]);
  });

  test("an amount from the browser is refused, so it can never be charged", async () => {
    const response = await place(await body("JAZZCASH", { reviewedTotalPaisa: 100 }));
    expect([response.status, response.body.code]).toEqual([409, "TOTAL_CHANGED"]);
    expect(await database.db.payment.count()).toBe(0);
  });

  test("a repeated request gets the same payment, and no secret is stored with it", async () => {
    const [order, key] = [await body("JAZZCASH"), randomUUID()];
    const first = await place(order, key);
    expect((await place(order, key)).body).toEqual(first.body);
    expect(await database.db.payment.count()).toBe(1);
    expect(JSON.stringify(await database.db.idempotencyKey.findMany())).not.toMatch(/test-jazzcash-password|pp_/);
  });
});

describe("a payment that went well", () => {
  test("pays the payment, places the order, writes history and tells the kitchen", async () => {
    const { code, form } = await online();
    later(3);
    const response = await webhook(message(form)).expect(200);
    expect(response.body.pp_SecureHash).toBe(secureHash(response.body as Fields, SALT));
    const { status, paid, payments, moves, order } = await state(code);
    expect([status, paid, moves]).toEqual(["PLACED", "PAID", ["PENDING_PAYMENT", "PLACED"]]);
    expect(order).toMatchObject({ placedAt: now, version: 2 });
    expect(payments).toMatchObject([{ status: "PAID", providerTxnId: "261223000001", verifiedAt: now }]);
    expect(payments[0]?.raw).toMatchObject({ pp_ResponseCode: "000" });
    expect(payments[0]?.raw).not.toHaveProperty("pp_CNIC");
    expect(placed).toEqual([{ branchId: order.branchId, orderId: order.id, code }]);
  });

  test("a form works as well as JSON", async () => {
    const { code, form } = await online();
    await request(started.server).post("/v1/webhooks/jazzcash").type("form").send(message(form)).expect(200);
    expect((await state(code)).status).toBe("PLACED");
  });

  test("AC-3.4-2 the same message three times, one after another", async () => {
    const { code, form } = await online();
    for (let time = 0; time < 3; time++) await webhook(message(form)).expect(200);
    const { payments, moves, order } = await state(code);
    expect([payments.length, moves, order.version, placed.length]).toEqual([1, ["PENDING_PAYMENT", "PLACED"], 2, 1]);
  });

  test("AC-3.4-2 and three at the same moment", async () => {
    const { code, form } = await online();
    const answers = await Promise.all([1, 2, 3].map(() => webhook(message(form))));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    const { payments, moves, order } = await state(code);
    expect([payments.length, moves, order.version, placed.length]).toEqual([1, ["PENDING_PAYMENT", "PLACED"], 2, 1]);
  });

  test("pending first, then paid", async () => {
    const { code, form } = await online();
    await webhook(message(form, { pp_ResponseCode: "157" })).expect(200);
    expect(await state(code)).toMatchObject({ status: "PENDING_PAYMENT", paid: "UNPAID" });
    await webhook(message(form)).expect(200);
    expect(await state(code)).toMatchObject({ status: "PLACED", paid: "PAID" });
  });
});

describe("AC-3.4-1 a message that is not from JazzCash", () => {
  test.each<[string, (form: Fields) => object]>([
    ["signed with another secret", (form) => message(form, {}, "guessed-salt")],
    ["changed after signing", (form) => ({ ...message(form, { pp_ResponseCode: "199" }), pp_ResponseCode: "000" })],
    ["without a signature", (form) => ({ ...message(form), pp_SecureHash: "" })],
    ["with a signature of the wrong shape", (form) => ({ ...message(form), pp_SecureHash: "é".repeat(64) })],
    ["with a list in it", (form) => ({ ...message(form), pp_Amount: ["1", "2"] })],
    ["for another merchant", (form) => message(form, { pp_MerchantID: "MC99999" })],
    ["empty", () => ({})],
  ])("%s", async (_name, forge) => {
    const { code, form } = await online();
    const before = await state(code);
    const response = await webhook(forge(form));
    expect(response.status).toBe(400);
    expect(await state(code)).toEqual(before);
    expect(placed).toEqual([]);
    expect(logs()).toContain('"securityEvent":"PAYMENT_BAD_SIGNATURE"');
  });
});

describe("AC-3.4-3 money that does not fit the order", () => {
  test.each<[string, Fields]>([
    ["AMOUNT_MISMATCH", { pp_Amount: "100" }],
    ["CURRENCY_MISMATCH", { pp_TxnCurrency: "USD" }],
    ["ORDER_MISMATCH", { pp_BillReference: "SCZZZZZZ" }],
  ])("%s: flagged, not placed, and somebody is told", async (reason, change) => {
    const { code, form } = await online();
    await webhook(message(form, change)).expect(200);
    const { status, paid, payments } = await state(code);
    expect([status, paid]).toEqual(["PENDING_PAYMENT", "FLAGGED"]);
    expect(payments).toMatchObject([{ status: "FLAGGED", flagReason: reason }]);
    expect(placed).toEqual([]);
    expect(logs()).toContain(`"alert":"PAYMENT_${reason}"`);

    // It stays for a person to decide: no second payment, and no automatic cancel.
    expect((await post(`/orders/${code}/pay`, { phone: PHONE })).body.code).toBe("NOT_PAYABLE");
    later(60);
    expect(await started.app.get(UnpaidOrdersJob).run()).toBe(0);
  });

  test("a transaction id that already paid for another order", async () => {
    const [first, second] = [await online(), await online()];
    await webhook(message(first.form)).expect(200);
    await webhook(message(second.form)).expect(200);
    expect(await state(second.code)).toMatchObject({ status: "PENDING_PAYMENT", payments: [{ flagReason: "TRANSACTION_REUSED", providerTxnId: null }] });
  });

  test.each<[string, Fields]>([
    ["121, which the sources disagree about", { pp_ResponseCode: "121" }],
    ["no result", { pp_ResponseCode: "" }],
    ["no amount", { pp_Amount: "" }],
    ["no order number", { pp_BillReference: "" }],
  ])("an unclear message changes nothing and calls a person: %s", async (_name, change) => {
    const { code, form } = await online();
    await webhook(message(form, change)).expect(200);
    expect(await state(code)).toMatchObject({ status: "PENDING_PAYMENT", paid: "UNPAID", payments: [{ status: "UNPAID" }] });
    expect(logs()).toContain('"alert":"PAYMENT_UNCLEAR_MESSAGE"');
    // A clear one afterwards still counts.
    await webhook(message(form)).expect(200);
    expect((await state(code)).status).toBe("PLACED");
  });

  test("a reference we never gave out", async () => {
    await webhook(message({ pp_TxnRefNo: "T1", pp_Amount: "100", pp_BillReference: "SCZZZZZZ" })).expect(200);
    expect(logs()).toContain('"alert":"PAYMENT_UNKNOWN_REFERENCE"');
  });
});

describe("a payment that failed", () => {
  const pay = (code: string, phone = PHONE) => post(`/orders/${code}/pay`, { phone });
  const failed = { pp_ResponseCode: "199", pp_ResponseMessage: "Insufficient balance", pp_RetreivalReferenceNo: "" };

  test("is marked, and the customer can try again", async () => {
    const { code, form } = await online();
    await webhook(message(form, failed)).expect(200);
    expect(await state(code)).toMatchObject({ status: "PENDING_PAYMENT", paid: "FAILED", payments: [{ status: "FAILED" }] });

    later(2);
    const again = (await pay(code).expect(200)).body.payment.fields as Fields;
    expect(again.pp_TxnRefNo).not.toBe(form.pp_TxnRefNo);
    // The time to pay is counted from the order, not from the last try.
    expect(again).toMatchObject({ pp_Amount: form.pp_Amount, pp_TxnExpiryDateTime: form.pp_TxnExpiryDateTime });
    expect(await state(code)).toMatchObject({ paid: "UNPAID", payments: [{ status: "FAILED" }, { status: "UNPAID" }] });

    await webhook(message(again)).expect(200);
    expect(await state(code)).toMatchObject({ status: "PLACED", paid: "PAID", payments: [{ status: "FAILED" }, { status: "PAID" }] });
  });

  test("an old try that fails late does not disturb the new one", async () => {
    const { code, form } = await online();
    later(1);
    await pay(code).expect(200);
    await webhook(message(form, failed)).expect(200);
    expect(await state(code)).toMatchObject({ paid: "UNPAID", payments: [{ status: "FAILED" }, { status: "UNPAID" }] });
  });

  test("leaving the first try open and failing the second shows as failed, and the first can still pay", async () => {
    const { code, form } = await online();
    later(1);
    const second = (await pay(code).expect(200)).body.payment.fields as Fields;
    await webhook(message(second, failed)).expect(200);
    expect(await state(code)).toMatchObject({ paid: "FAILED", payments: [{ status: "UNPAID" }, { status: "FAILED" }] });
    await webhook(message(form)).expect(200);
    expect(await state(code)).toMatchObject({ status: "PLACED", paid: "PAID" });
  });

  test("two presses of Try again make one new payment", async () => {
    const { code, form } = await online();
    await webhook(message(form, failed));
    later(1);
    const [one, two] = await Promise.all([pay(code), pay(code)]);
    expect(one.body).toEqual(two.body);
    expect((await state(code)).payments).toHaveLength(2);
  });

  test("paying twice keeps the order and flags the second payment for a refund", async () => {
    const { code, form } = await online();
    later(1);
    const second = (await pay(code).expect(200)).body.payment.fields as Fields;
    await webhook(message(form));
    await webhook(message(second, { pp_RetreivalReferenceNo: "261223000002" })).expect(200);
    expect(await state(code)).toMatchObject({ status: "PLACED", paid: "PAID", payments: [{ status: "PAID" }, { status: "FLAGGED", flagReason: "ALREADY_PAID" }] });
    expect(logs()).toContain('"alert":"PAYMENT_ALREADY_PAID"');
  });

  test("only for whoever knows the phone, and only while it is waiting", async () => {
    const { code, form } = await online();
    expect((await pay(code, "03017654321")).status).toBe(404);
    expect((await pay("SC-ZZZZZZ")).status).toBe(404);
    later(30);
    expect((await pay(code)).status).toBe(409);
    now = NOON;
    await webhook(message(form));
    expect((await pay(code)).status).toBe(409);
  });
});

describe("AC-3.4-4 an order nobody pays for", () => {
  const run = () => started.app.get(UnpaidOrdersJob).run();

  test("is cancelled after 30 minutes, not before, and once", async () => {
    const { code } = await online();
    await place(await body("COD"));
    now = new Date(NOON.getTime() + 30 * MINUTE - 1);
    expect(await run()).toBe(0);
    later(30);
    expect((await Promise.all([run(), run()])).reduce((sum, count) => sum + count)).toBe(1);
    expect(await state(code)).toMatchObject({ status: "CANCELLED", moves: ["PENDING_PAYMENT", "CANCELLED"] });
    expect(await database.db.order.count({ where: { status: "PLACED" } })).toBe(1);
  });

  test("money that arrives after that is flagged, and the order stays cancelled", async () => {
    const { code, form } = await online();
    later(31);
    await run();
    await webhook(message(form)).expect(200);
    expect(await state(code)).toMatchObject({ status: "CANCELLED", paid: "FLAGGED", payments: [{ flagReason: "ORDER_CANCELLED" }] });
    expect(logs()).toContain('"alert":"PAYMENT_ORDER_CANCELLED"');
  });

  test("a payment and the cancel at the same moment: one of them wins, never both", async () => {
    for (let round = 0; round < 5; round++) {
      now = NOON;
      const { code, form } = await online();
      later(30);
      await Promise.all([webhook(message(form, { pp_RetreivalReferenceNo: `R${round}` })), run()]);
      const { status, paid, moves } = await state(code);
      expect(moves).toHaveLength(2);
      expect([["PLACED", "PAID"], ["CANCELLED", "FLAGGED"]]).toContainEqual([status, paid]);
    }
  });
});

describe("the customer comes back from JazzCash", () => {
  const back = (fields: object) => request(started.server).post("/v1/payments/jazzcash/return").type("form").send(fields);

  test("the signed form counts, and leads to the order page with nothing in its address", async () => {
    const { code, form } = await online();
    const response = await back(message(form));
    expect([response.status, response.headers.location]).toEqual([303, `https://shop.example.com/order/${code}`]);
    expect((await state(code)).status).toBe("PLACED");
    await webhook(message(form)).expect(200);
    expect(placed).toHaveLength(1);
  });

  test("a forged one changes nothing, wherever it leads", async () => {
    const { code, form } = await online();
    const response = await back({ ...message(form, {}, "guessed"), next: "https://evil.example.com" });
    expect([response.status, response.headers.location]).toEqual([303, `https://shop.example.com/order/${code}`]);
    expect((await state(code)).status).toBe("PENDING_PAYMENT");
    expect((await back({})).headers.location).toBe("https://shop.example.com/menu");
  });

  test("the order page's own question shows how it went", async () => {
    const { code, form } = await online();
    const ask = async () => orderReceiptResponseSchema.parse((await post(`/orders/${code}/receipt`, { phone: PHONE })).body);
    expect(await ask()).toMatchObject({ status: "PENDING_PAYMENT", paymentStatus: "UNPAID" });
    await webhook(message(form));
    expect(await ask()).toMatchObject({ status: "PLACED", paymentStatus: "PAID" });
  });
});

describe("AC-3.4-5 cash", () => {
  const settings = (data: object) => database.db.shopSettings.updateMany({ data });
  const askCode = (phone = PHONE) => post("/otp/request", { phone });
  const latest = () => sent.at(-1)?.code ?? "";
  const wrong = () => (latest() === "000000" ? "000001" : "000000");

  test("up to the limit is fine and stays uncollected; one paisa over is refused", async () => {
    const order = await body("COD");
    await settings({ codCapPaisa: BigInt(order.reviewedTotalPaisa) });
    const { code } = (await place(order).expect(201)).body;
    expect(await state(code)).toMatchObject({ status: "PLACED", paid: "COD_PENDING", payments: [{ provider: "COD", status: "COD_PENDING", reference: null }] });
    expect(placed).toHaveLength(1);

    await settings({ codCapPaisa: BigInt(order.reviewedTotalPaisa - 1) });
    const response = await place(order);
    expect([response.status, response.body.code]).toEqual([422, "CASH_LIMIT"]);
    expect(await database.db.order.count()).toBe(1);
    // The limit is for cash only.
    await place(await body("JAZZCASH")).expect(201);
  });

  test("with the phone code on, there is no order without the right one", async () => {
    await settings({ codOtpRequired: true });
    const order = await body("COD");
    expect((await place(order)).body.code).toBe("PHONE_CODE_REQUIRED");
    expect((await place({ ...order, phoneCode: "123456" })).body.code).toBe("PHONE_CODE_WRONG");

    expect((await askCode().expect(200)).body).toEqual({ validForSeconds: 300 });
    expect(sent).toEqual([{ phone: "+923001234567", code: expect.stringMatching(/^\d{6}$/) as string }]);
    expect((await place({ ...order, phoneCode: wrong() })).body.code).toBe("PHONE_CODE_WRONG");
    // Somebody else's number cannot use it.
    expect((await place({ ...order, contact: { name: "B", phone: "03017654321" }, phoneCode: latest() })).body.code).toBe("PHONE_CODE_WRONG");
    expect(await database.db.order.count()).toBe(0);

    const key = randomUUID();
    const first = await place({ ...order, phoneCode: latest() }, key).expect(201);
    // A retry of the same request finds its order, though the code is used up; a new order needs a new code.
    expect((await place({ ...order, phoneCode: latest() }, key)).body).toEqual(first.body);
    expect((await place({ ...order, phoneCode: latest() })).body.code).toBe("PHONE_CODE_WRONG");
    expect(await database.db.order.count()).toBe(1);
  });

  test("two different orders at once cannot share one code", async () => {
    await settings({ codOtpRequired: true });
    await askCode();
    const order = { ...(await body("COD")), phoneCode: latest() };
    const answers = await Promise.all([place(order), place(order)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 422]);
  });

  test("three wrong guesses, five minutes, or a newer code end it", async () => {
    await settings({ codOtpRequired: true });
    const order = await body("COD");
    await askCode();
    for (let guess = 0; guess < 3; guess++) await place({ ...order, phoneCode: wrong() });
    expect((await place({ ...order, phoneCode: latest() })).status).toBe(422);

    await askCode();
    const older = latest();
    later(5);
    expect((await place({ ...order, phoneCode: older })).status).toBe(422);
    await askCode();
    if (older !== latest()) expect((await place({ ...order, phoneCode: older })).status).toBe(422);
    await place({ ...order, phoneCode: latest() }).expect(201);
  });

  test("three codes per phone in ten minutes, even when asked for all at once", async () => {
    await settings({ codOtpRequired: true });
    const answers = await Promise.all(Array.from({ length: 5 }, () => askCode()));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 429, 429]);
    later(10);
    await askCode().expect(200);
  });

  test("a code that could not be sent does not count, and an online order needs none", async () => {
    expect((await askCode()).body.code).toBe("PHONE_CODE_NOT_NEEDED");
    await settings({ codOtpRequired: true });
    senderWorks = false;
    expect((await askCode()).status).toBe(503);
    expect(await database.db.phoneCode.count()).toBe(0);
    await place(await body("JAZZCASH")).expect(201);
  });

  test("the code is not readable in the database", async () => {
    await settings({ codOtpRequired: true });
    await askCode();
    expect((await database.db.phoneCode.findFirstOrThrow()).codeHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

test("no secret, message, phone or code reaches the logs", async () => {
  await database.db.shopSettings.updateMany({ data: { codOtpRequired: true } });
  await post("/otp/request", { phone: PHONE });
  const { form } = await online();
  await webhook(message(form, {}, "guessed"));
  await webhook(message(form, { pp_Amount: "1" }));
  const code = sent[0]?.code ?? "";
  expect(logs()).toContain("PAYMENT_AMOUNT_MISMATCH");
  expect(logs()).not.toMatch(/test-integrity-salt|test-jazzcash-password|pp_|1234567|Thank you for using/);
  expect(logs()).not.toMatch(new RegExp(`\\b${code}\\b`));
  for (const value of [form.pp_SecureHash, form.pp_TxnRefNo]) expect(logs()).not.toContain(value);
});
