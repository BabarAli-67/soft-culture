import { randomUUID } from "node:crypto";
import type { ThrottlerStorage } from "@nestjs/throttler";
import {
  type CashUpList,
  type Dashboard,
  type Expense,
  type ExpenseList,
  type ExpenseRuleList,
  type ProfitView,
  ROLES,
  type ReconciliationDetail,
  type ReminderList,
} from "@sc/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { seedCatalogue } from "../src/database/seed-catalogue.js";
import { makeStaff, seedRbac } from "../src/database/seed-rbac.js";
import { FinanceJob } from "../src/modules/finance/finance.job.js";
import { Clock } from "../src/modules/shop/clock.js";
import { RedisThrottlerStorage } from "../src/redis/redis-throttler.storage.js";
import { REDIS } from "../src/redis/redis.module.js";
import { createDatabase, offlineRedis, startApp } from "./support.js";

/**
 * The money screens: the daily cash count, reading a payment
 * company's file, the bills, the reminders and the profit.
 *
 * Every figure is checked against a sum worked out by hand in the comments, on
 * a fixed set of orders and bills, so a change that quietly alters a total
 * fails here (AC-5.1-3).
 * Needs the PostgreSQL server in infra/docker-compose.yml.
 */

let database: Awaited<ReturnType<typeof createDatabase>>;
let started: Awaited<ReturnType<typeof startApp>>;
let now: Date = new Date("2026-12-23T07:00:00Z");

/** Wednesday noon in Karachi, five hours ahead of UTC. */
const NOON = new Date("2026-12-23T07:00:00Z");
const TODAY = "2026-12-23";
const PASSWORD = "a-long-enough-test-password";
const passes = new Map<string, string>();

const storage: ThrottlerStorage = {
  increment: () => Promise.resolve({ totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
};

const api = () => request(started.server);
const as = (role: string) => passes.get(role) ?? "";
const read = (path: string, role = "super_admin") => api().get(path).set("Authorization", `Bearer ${as(role)}`);
const send = (method: "post" | "put", path: string, role = "super_admin") =>
  api()[method](path).set("Authorization", `Bearer ${as(role)}`);

/** Karachi is five hours ahead, so a day there starts at 19:00 the evening before. */
const at = (day: string, hour = 12) => new Date(`${day}T${String(hour - 5).padStart(2, "0")}:00:00Z`);

beforeAll(async () => {
  database = await createDatabase();
  started = await startApp({
    env: { DATABASE_URL: database.url },
    override: (builder) =>
      builder
        .overrideProvider(REDIS)
        .useValue(offlineRedis)
        .overrideProvider(RedisThrottlerStorage)
        .useValue(storage)
        .overrideProvider(Clock)
        .useValue({ now: () => now }),
  });
  await seedRbac(database.db);
  for (const role of ROLES) {
    const email = `${role}@example.com`;
    await makeStaff(database.db, { email, name: `A ${role}`, role, password: PASSWORD });
    const answer = await api().post("/v1/admin/auth/login").send({ email, password: PASSWORD }).expect(200);
    passes.set(role, (answer.body as { accessToken: string }).accessToken);
  }
}, 120_000);

afterAll(async () => {
  await started.app.close();
  await database.drop();
});

beforeEach(async () => {
  now = NOON;
  await database.db.$executeRaw`TRUNCATE branches, idempotency_keys CASCADE`;
  await database.db.auditLog.deleteMany({});
  await seedCatalogue(database.db);
});

async function branchId(): Promise<string> {
  const branch = await database.db.branch.findFirstOrThrow({ select: { id: true } });
  return branch.id;
}

async function customerId(): Promise<string> {
  const branch = await branchId();
  const found = await database.db.customer.findFirst({ where: { branchId: branch }, select: { id: true } });
  if (found) return found.id;
  const made = await database.db.customer.create({
    data: { branchId: branch, name: "A regular", phoneE164: "+923001234567" },
    select: { id: true },
  });
  return made.id;
}

interface Fake {
  total: number;
  at: Date;
  status?: "PLACED" | "DELIVERED" | "CANCELLED" | "PENDING_PAYMENT";
  paymentMethod?: "COD" | "JAZZCASH" | "CARD";
  paymentStatus?: "UNPAID" | "PAID" | "COD_PENDING" | "COLLECTED";
  /** What the drinks on it cost to make, in paisa. */
  costPaisa?: number;
  /** The company's own id for the payment, when there is one. */
  providerTxnId?: string;
}

/** An order written straight into the database, so a test can place it on any day. */
async function order(fake: Fake): Promise<{ id: string; code: string }> {
  const branch = await branchId();
  const customer = await customerId();
  const status = fake.status ?? "DELIVERED";
  const code = `SC-${randomUUID().slice(0, 6).toUpperCase()}`;
  const made = await database.db.order.create({
    data: {
      branchId: branch,
      customerId: customer,
      code,
      status,
      type: "PICKUP",
      paymentMethod: fake.paymentMethod ?? "COD",
      paymentStatus: fake.paymentStatus ?? (status === "PENDING_PAYMENT" ? "UNPAID" : "COLLECTED"),
      subtotalPaisa: BigInt(fake.total),
      taxPaisa: 0n,
      deliveryFeePaisa: 0n,
      discountPaisa: 0n,
      totalPaisa: BigInt(fake.total),
      placedAt: status === "PENDING_PAYMENT" ? null : fake.at,
      createdAt: fake.at,
    },
    select: { id: true },
  });

  if (fake.costPaisa !== undefined) {
    const product = await database.db.product.findFirstOrThrow({ select: { id: true, name: true } });
    await database.db.orderItem.create({
      data: {
        orderId: made.id,
        productId: product.id,
        nameSnapshot: product.name,
        unitPricePaisa: BigInt(fake.total),
        qty: 1,
        lineTotalPaisa: BigInt(fake.total),
        optionsSnapshot: [],
        materialsSnapshot: [
          { materialId: randomUUID(), name: "Beans", unit: "g", perOne: 18, amount: 18, costPerUnitPaisa: 1, costPaisa: fake.costPaisa },
        ],
      },
    });
  }

  if (fake.providerTxnId !== undefined) {
    await database.db.payment.create({
      data: {
        orderId: made.id,
        provider: fake.paymentMethod ?? "JAZZCASH",
        status: "PAID",
        amountPaisa: BigInt(fake.total),
        providerTxnId: fake.providerTxnId,
        reference: `ref-${fake.providerTxnId}`,
        verifiedAt: fake.at,
      },
    });
  }
  return { id: made.id, code };
}

async function bill(what: {
  amountPaisa: number;
  category?: "RENT" | "UTILITIES" | "SALARIES" | "INVENTORY" | "OTHER";
  incurredOn?: string;
  dueOn?: string | null;
  status?: "DRAFT" | "DUE" | "PAID" | "OVERDUE";
  vendor?: string;
}): Promise<string> {
  const branch = await branchId();
  const made = await database.db.expense.create({
    data: {
      branchId: branch,
      category: what.category ?? "OTHER",
      status: what.status ?? "DUE",
      amountPaisa: BigInt(what.amountPaisa),
      vendor: what.vendor ?? "A supplier",
      incurredOn: new Date(`${what.incurredOn ?? TODAY}T00:00:00Z`),
      dueOn: what.dueOn === null ? null : new Date(`${what.dueOn ?? TODAY}T00:00:00Z`),
      paidOn: (what.status ?? "DUE") === "PAID" ? new Date(`${what.incurredOn ?? TODAY}T00:00:00Z`) : null,
    },
    select: { id: true },
  });
  return made.id;
}

const job = (): FinanceJob => started.app.get(FinanceJob);

/* ========================================================= the cash count */

describe("the daily cash count", () => {
  test("works the expected cash out from the orders themselves", async () => {
    // Cash taken today: 120000 + 80000 = 200000. The card payment is not cash,
    // and the order still out with a rider has not been collected yet.
    await order({ total: 120_000, at: at(TODAY, 9) });
    await order({ total: 80_000, at: at(TODAY, 11) });
    await order({ total: 500_000, at: at(TODAY, 10), paymentMethod: "CARD", paymentStatus: "PAID" });
    await order({ total: 300_000, at: at(TODAY, 10), paymentStatus: "COD_PENDING" });

    const { days } = (await read("/v1/admin/finance/cash-ups").expect(200)).body as CashUpList;
    const today = days.find((day) => day.onDay === TODAY);
    expect(today?.expectedPaisa).toBe(200_000);
    expect(today?.orders).toBe(2);
    expect(today?.state).toBe("OPEN");
  });

  test("closes a day that matches exactly, with no reason needed", async () => {
    await order({ total: 200_000, at: at(TODAY, 9) });
    const answer = await send("post", "/v1/admin/finance/cash-ups")
      .send({ onDay: TODAY, countedPaisa: 200_000 })
      .expect(201);
    const closed = answer.body as { state: string; differencePaisa: number; countedBy: string };
    expect(closed.state).toBe("CLOSED");
    expect(closed.differencePaisa).toBe(0);
    expect(closed.countedBy).toBe("A super_admin");
  });

  test("refuses to close a day that is short without saying why", async () => {
    await order({ total: 200_000, at: at(TODAY, 9) });
    const answer = await send("post", "/v1/admin/finance/cash-ups")
      .send({ onDay: TODAY, countedPaisa: 195_000 })
      .expect(400);
    expect(JSON.stringify(answer.body)).toContain("say why");
  });

  test("takes a short count with a reason, and says how short", async () => {
    await order({ total: 200_000, at: at(TODAY, 9) });
    const answer = await send("post", "/v1/admin/finance/cash-ups")
      .send({ onDay: TODAY, countedPaisa: 195_000, reason: "a rider took change and did not return it" })
      .expect(201);
    // 195000 counted less 200000 expected = 5000 missing.
    expect((answer.body as { differencePaisa: number }).differencePaisa).toBe(-5_000);
  });

  test("records more in the till than there should be, which is just as wrong", async () => {
    await order({ total: 200_000, at: at(TODAY, 9) });
    const answer = await send("post", "/v1/admin/finance/cash-ups")
      .send({ onDay: TODAY, countedPaisa: 201_000, reason: "somebody left a tip in the drawer" })
      .expect(201);
    expect((answer.body as { differencePaisa: number }).differencePaisa).toBe(1_000);
  });

  test("will not count a day twice", async () => {
    await order({ total: 200_000, at: at(TODAY, 9) });
    await send("post", "/v1/admin/finance/cash-ups").send({ onDay: TODAY, countedPaisa: 200_000 }).expect(201);
    await send("post", "/v1/admin/finance/cash-ups").send({ onDay: TODAY, countedPaisa: 200_000 }).expect(409);
  });

  test("will not count a day that has not happened", async () => {
    await send("post", "/v1/admin/finance/cash-ups").send({ onDay: "2027-01-01", countedPaisa: 0 }).expect(400);
  });

  test("ignores what the panel thinks the takings were", async () => {
    await order({ total: 200_000, at: at(TODAY, 9) });
    // Even sent a wild expected figure, the server works it out itself.
    const answer = await send("post", "/v1/admin/finance/cash-ups")
      .send({ onDay: TODAY, countedPaisa: 200_000, expectedPaisa: 1 })
      .expect(201);
    expect((answer.body as { expectedPaisa: number }).expectedPaisa).toBe(200_000);
  });

  test("writes the count to the audit trail", async () => {
    await order({ total: 200_000, at: at(TODAY, 9) });
    await send("post", "/v1/admin/finance/cash-ups").send({ onDay: TODAY, countedPaisa: 200_000 }).expect(201);
    const noted = await database.db.auditLog.findFirst({ where: { action: "finance.cash_up" } });
    expect(noted).not.toBeNull();
  });
});

/* ========================================= the payment company's own file */

describe("reading a payment company's file", () => {
  const file = (rows: string) => `Transaction ID,Amount,Status,Settlement Date\n${rows}`;

  test("matches rows to our payments by their transaction id", async () => {
    await order({ total: 150_000, at: at(TODAY, 9), paymentMethod: "JAZZCASH", paymentStatus: "PAID", providerTxnId: "JC-1001" });
    await order({ total: 90_000, at: at(TODAY, 10), paymentMethod: "JAZZCASH", paymentStatus: "PAID", providerTxnId: "JC-1002" });

    const answer = await send("post", "/v1/admin/finance/reconciliations")
      .send({
        provider: "JAZZCASH",
        filename: "december.csv",
        csv: file("JC-1001,1500.00,SUCCESS,23/12/2026\nJC-1002,900.00,SUCCESS,23/12/2026"),
      })
      .expect(201);

    const { reconciliation, problems } = answer.body as ReconciliationDetail;
    expect(reconciliation.rowCount).toBe(2);
    expect(reconciliation.matched).toBe(2);
    expect(reconciliation.unmatched).toBe(0);
    expect(problems).toHaveLength(0);
  });

  test("puts a row with an unknown transaction id on the unmatched list", async () => {
    await order({ total: 150_000, at: at(TODAY, 9), paymentMethod: "JAZZCASH", paymentStatus: "PAID", providerTxnId: "JC-1001" });

    const answer = await send("post", "/v1/admin/finance/reconciliations")
      .send({ provider: "JAZZCASH", filename: "odd.csv", csv: file("JC-1001,1500.00,SUCCESS,\nJC-9999,2500.00,SUCCESS,") })
      .expect(201);

    const { reconciliation, problems } = answer.body as ReconciliationDetail;
    expect(reconciliation.matched).toBe(1);
    expect(reconciliation.unmatched).toBe(1);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.providerTxnId).toBe("JC-9999");
    expect(problems[0]?.outcome).toBe("UNMATCHED");
    expect(problems[0]?.orderCode).toBeNull();
  });

  test("flags a row that matches but disagrees about the money", async () => {
    const made = await order({
      total: 150_000,
      at: at(TODAY, 9),
      paymentMethod: "JAZZCASH",
      paymentStatus: "PAID",
      providerTxnId: "JC-1001",
    });

    // They say Rs 1400, our records say Rs 1500. Neither matched nor missing.
    const answer = await send("post", "/v1/admin/finance/reconciliations")
      .send({ provider: "JAZZCASH", filename: "short.csv", csv: file("JC-1001,1400.00,SUCCESS,") })
      .expect(201);

    const { reconciliation, problems } = answer.body as ReconciliationDetail;
    expect(reconciliation.matched).toBe(0);
    expect(reconciliation.disagreeing).toBe(1);
    expect(problems[0]?.outcome).toBe("DISAGREES");
    expect(problems[0]?.amountPaisa).toBe(140_000);
    expect(problems[0]?.oursPaisa).toBe(150_000);
    expect(problems[0]?.orderCode).toBe(made.code);
  });

  test("changes nothing about the payment itself", async () => {
    const made = await order({
      total: 150_000,
      at: at(TODAY, 9),
      paymentMethod: "JAZZCASH",
      paymentStatus: "PAID",
      providerTxnId: "JC-1001",
    });
    await send("post", "/v1/admin/finance/reconciliations")
      .send({ provider: "JAZZCASH", filename: "a.csv", csv: file("JC-1001,1400.00,REVERSED,") })
      .expect(201);
    const payment = await database.db.payment.findFirstOrThrow({ where: { orderId: made.id } });
    expect(payment.status).toBe("PAID");
    expect(Number(payment.amountPaisa)).toBe(150_000);
  });

  test("refuses the same file a second time", async () => {
    await order({ total: 150_000, at: at(TODAY, 9), paymentMethod: "JAZZCASH", paymentStatus: "PAID", providerTxnId: "JC-1001" });
    const csv = file("JC-1001,1500.00,SUCCESS,");
    await send("post", "/v1/admin/finance/reconciliations").send({ provider: "JAZZCASH", filename: "a.csv", csv }).expect(201);
    const again = await send("post", "/v1/admin/finance/reconciliations")
      .send({ provider: "JAZZCASH", filename: "a-copy.csv", csv })
      .expect(409);
    expect(JSON.stringify(again.body)).toContain("already read in");
  });

  test("refuses a file with no transaction id column", async () => {
    const answer = await send("post", "/v1/admin/finance/reconciliations")
      .send({ provider: "JAZZCASH", filename: "wrong.csv", csv: "Name,Total\nSomebody,100" })
      .expect(400);
    expect(JSON.stringify(answer.body)).toContain("transaction id column");
  });

  test("reads rupees written with commas, symbols and brackets", async () => {
    await order({ total: 125_050, at: at(TODAY, 9), paymentMethod: "JAZZCASH", paymentStatus: "PAID", providerTxnId: "JC-A" });
    const answer = await send("post", "/v1/admin/finance/reconciliations")
      .send({ provider: "JAZZCASH", filename: "messy.csv", csv: file('JC-A,"Rs 1,250.50",SUCCESS,2026-12-23') })
      .expect(201);
    expect((answer.body as ReconciliationDetail).reconciliation.matched).toBe(1);
  });

  test("keeps the result, so last week's import can be read back", async () => {
    await order({ total: 150_000, at: at(TODAY, 9), paymentMethod: "JAZZCASH", paymentStatus: "PAID", providerTxnId: "JC-1001" });
    const made = await send("post", "/v1/admin/finance/reconciliations")
      .send({ provider: "JAZZCASH", filename: "a.csv", csv: file("JC-1001,1500.00,SUCCESS,\nJC-X,100.00,SUCCESS,") })
      .expect(201);
    const id = (made.body as ReconciliationDetail).reconciliation.id;
    const again = await read(`/v1/admin/finance/reconciliations/${id}`).expect(200);
    expect((again.body as ReconciliationDetail).problems).toHaveLength(1);
  });
});

/* ================================================================= bills */

describe("the bills", () => {
  test("writes one down and marks it as one to pay", async () => {
    const answer = await send("post", "/v1/admin/finance/expenses")
      .send({ category: "UTILITIES", amountPaisa: 45_000, vendor: "K-Electric", incurredOn: TODAY, dueOn: "2026-12-31" })
      .expect(201);
    const made = answer.body as Expense;
    expect(made.status).toBe("DUE");
    expect(made.amountPaisa).toBe(45_000);
    expect(made.createdBy).toBe("A super_admin");
  });

  test("treats one with no day to pay by as already paid", async () => {
    const answer = await send("post", "/v1/admin/finance/expenses")
      .send({ category: "OTHER", amountPaisa: 1_000, incurredOn: TODAY })
      .expect(201);
    const made = answer.body as Expense;
    expect(made.status).toBe("PAID");
    expect(made.paidOn).toBe(TODAY);
  });

  test("takes a back-dated bill without complaint", async () => {
    const answer = await send("post", "/v1/admin/finance/expenses")
      .send({ category: "RENT", amountPaisa: 500_000, incurredOn: "2026-11-01", dueOn: "2026-11-05" })
      .expect(201);
    // Its day went weeks ago, so it reads as late at once.
    expect((answer.body as Expense).status).toBe("OVERDUE");
  });

  test("shows a bill past its day as late without anything having run", async () => {
    await bill({ amountPaisa: 20_000, dueOn: "2026-12-20" });
    const { expenses } = (await read("/v1/admin/finance/expenses").expect(200)).body as ExpenseList;
    expect(expenses[0]?.status).toBe("OVERDUE");
  });

  test("marks one paid, and remembers the day the money left", async () => {
    const id = await bill({ amountPaisa: 20_000, dueOn: "2026-12-31" });
    const answer = await send("post", `/v1/admin/finance/expenses/${id}/paid`).send({}).expect(201);
    const paid = answer.body as Expense;
    expect(paid.status).toBe("PAID");
    expect(paid.paidOn).toBe(TODAY);
  });

  test("will not pay the same bill twice", async () => {
    const id = await bill({ amountPaisa: 20_000, dueOn: "2026-12-31" });
    await send("post", `/v1/admin/finance/expenses/${id}/paid`).send({}).expect(201);
    await send("post", `/v1/admin/finance/expenses/${id}/paid`).send({}).expect(409);
  });

  test("will not change a bill once it is paid", async () => {
    const id = await bill({ amountPaisa: 20_000, dueOn: "2026-12-31", status: "PAID" });
    await send("put", `/v1/admin/finance/expenses/${id}`)
      .send({ category: "OTHER", amountPaisa: 99, incurredOn: TODAY })
      .expect(409);
  });

  test("shows the stock drafts a restock left behind", async () => {
    await bill({ amountPaisa: 300_000, category: "INVENTORY", status: "DRAFT", dueOn: null, vendor: "The bean place" });
    const { expenses } = (await read("/v1/admin/finance/expenses?status=DRAFT").expect(200)).body as ExpenseList;
    expect(expenses).toHaveLength(1);
    expect(expenses[0]?.category).toBe("INVENTORY");
    expect(expenses[0]?.status).toBe("DRAFT");
  });

  test("turns a draft into a bill to pay, and refuses to pay one that is still a draft", async () => {
    const id = await bill({ amountPaisa: 300_000, category: "INVENTORY", status: "DRAFT", dueOn: null });
    await send("post", `/v1/admin/finance/expenses/${id}/paid`).send({}).expect(409);
    const answer = await send("post", `/v1/admin/finance/expenses/${id}/confirm`).send({}).expect(201);
    expect((answer.body as Expense).status).toBe("DUE");
    await send("post", `/v1/admin/finance/expenses/${id}/paid`).send({}).expect(201);
  });

  test("filters by what is late and by what is still coming", async () => {
    await bill({ amountPaisa: 10_000, dueOn: "2026-12-20" });
    await bill({ amountPaisa: 20_000, dueOn: "2026-12-31" });
    const late = (await read("/v1/admin/finance/expenses?status=OVERDUE").expect(200)).body as ExpenseList;
    const coming = (await read("/v1/admin/finance/expenses?status=DUE").expect(200)).body as ExpenseList;
    expect(late.expenses).toHaveLength(1);
    expect(late.expenses[0]?.amountPaisa).toBe(10_000);
    expect(coming.expenses).toHaveLength(1);
    expect(coming.expenses[0]?.amountPaisa).toBe(20_000);
  });
});

/* ====================================== bills that come round again (AC-5.1-1) */

describe("bills that come round again", () => {
  const rent = { name: "Rent", category: "RENT", amountPaisa: 2_500_000, vendor: "The landlord", every: "MONTH", dayOf: 5, startsOn: "2026-10-01" };

  test("writes the rent once a month, however many times the job runs — AC-5.1-1", async () => {
    await send("post", "/v1/admin/finance/rules").send(rent).expect(201);
    const branch = await branchId();

    // October, November and December: three months have come round.
    for (let run = 0; run < 5; run += 1) await job().makeBills(branch, TODAY);

    const made = await database.db.expense.findMany({ where: { branchId: branch, ruleId: { not: null } }, orderBy: { periodOn: "asc" } });
    expect(made).toHaveLength(3);
    expect(made.map((one) => one.periodOn?.toISOString().slice(0, 10))).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
    // 3 months at Rs 25,000 = Rs 75,000.
    expect(made.reduce((sum, one) => sum + Number(one.amountPaisa), 0)).toBe(7_500_000);
  });

  test("gives each month's bill the right day to pay by", async () => {
    await send("post", "/v1/admin/finance/rules").send(rent).expect(201);
    await job().makeBills(await branchId(), TODAY);
    const made = await database.db.expense.findMany({ where: { ruleId: { not: null } }, orderBy: { periodOn: "asc" } });
    expect(made.map((one) => one.dueOn?.toISOString().slice(0, 10))).toEqual(["2026-10-05", "2026-11-05", "2026-12-05"]);
  });

  test("makes the next month's bill once that month arrives, and not before", async () => {
    await send("post", "/v1/admin/finance/rules").send(rent).expect(201);
    const branch = await branchId();
    await job().makeBills(branch, TODAY);
    expect(await database.db.expense.count({ where: { ruleId: { not: null } } })).toBe(3);

    await job().makeBills(branch, "2027-01-02");
    expect(await database.db.expense.count({ where: { ruleId: { not: null } } })).toBe(4);
  });

  test("stops making bills once the rule is switched off", async () => {
    const made = await send("post", "/v1/admin/finance/rules").send(rent).expect(201);
    const id = (made.body as ExpenseRuleList).rules[0]?.id ?? "";
    await send("put", `/v1/admin/finance/rules/${id}/active`).send({ isActive: false }).expect(200);
    await job().makeBills(await branchId(), TODAY);
    expect(await database.db.expense.count({ where: { ruleId: { not: null } } })).toBe(0);
  });

  test("refuses a monthly day that some months do not have", async () => {
    await send("post", "/v1/admin/finance/rules").send({ ...rent, dayOf: 31 }).expect(422);
  });

  test("shows when a rule last made a bill", async () => {
    await send("post", "/v1/admin/finance/rules").send(rent).expect(201);
    await job().makeBills(await branchId(), TODAY);
    const { rules } = (await read("/v1/admin/finance/rules").expect(200)).body as ExpenseRuleList;
    expect(rules[0]?.lastMadeOn).toBe("2026-12-01");
  });
});

/* ==================================================== reminders (AC-5.1-2) */

describe("the reminders", () => {
  test("says nothing four days before a bill is due", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-27" });
    await job().writeReminders(await branchId(), TODAY);
    expect((await read("/v1/admin/finance/reminders").expect(200)).body as ReminderList).toMatchObject({ unread: 0 });
  });

  test("reminds three days before — AC-5.1-2", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-26", vendor: "K-Electric" });
    await job().writeReminders(await branchId(), TODAY);
    const { reminders, unread } = (await read("/v1/admin/finance/reminders").expect(200)).body as ReminderList;
    expect(unread).toBe(1);
    expect(reminders[0]?.kind).toBe("DUE_SOON");
    expect(reminders[0]?.body).toContain("K-Electric");
    expect(reminders[0]?.body).toContain("2026-12-26");
  });

  test("flags a bill as late the day after — AC-5.1-2", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-22" });
    await job().writeReminders(await branchId(), TODAY);
    const { reminders } = (await read("/v1/admin/finance/reminders").expect(200)).body as ReminderList;
    expect(reminders[0]?.kind).toBe("OVERDUE");
    expect(reminders[0]?.onDay).toBe("2026-12-23");
  });

  test("writes the same reminder once, however many times the job runs", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-26" });
    const branch = await branchId();
    for (let run = 0; run < 5; run += 1) await job().writeReminders(branch, TODAY);
    expect(await database.db.reminder.count()).toBe(1);
  });

  test("reminds once more when the day passes and it turns late", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-24" });
    const branch = await branchId();
    await job().writeReminders(branch, TODAY);
    await job().writeReminders(branch, "2026-12-25");
    const kinds = (await database.db.reminder.findMany({ orderBy: { kind: "asc" } })).map((one) => one.kind);
    expect(kinds).toEqual(["DUE_SOON", "OVERDUE"]);
  });

  test("says nothing about a bill already paid", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-22", status: "PAID" });
    await job().writeReminders(await branchId(), TODAY);
    expect(await database.db.reminder.count()).toBe(0);
  });

  test("stops nagging the moment the bill is paid", async () => {
    const id = await bill({ amountPaisa: 50_000, dueOn: "2026-12-22" });
    await job().writeReminders(await branchId(), TODAY);
    await send("post", `/v1/admin/finance/expenses/${id}/paid`).send({}).expect(201);
    expect(((await read("/v1/admin/finance/reminders").expect(200)).body as ReminderList).unread).toBe(0);
  });

  test("marks one as seen, and all of them at once", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-22" });
    await bill({ amountPaisa: 60_000, dueOn: "2026-12-24" });
    await job().writeReminders(await branchId(), TODAY);
    const { reminders } = (await read("/v1/admin/finance/reminders").expect(200)).body as ReminderList;
    expect(reminders).toHaveLength(2);

    const one = await send("post", `/v1/admin/finance/reminders/${reminders[0]?.id}/read`).send({}).expect(201);
    expect((one.body as ReminderList).unread).toBe(1);
    const all = await send("post", "/v1/admin/finance/reminders/read").send({}).expect(201);
    expect((all.body as ReminderList).unread).toBe(0);
  });

  test("shows the worries on the dashboard too", async () => {
    await bill({ amountPaisa: 50_000, dueOn: "2026-12-22" });
    await bill({ amountPaisa: 60_000, dueOn: "2026-12-25" });
    await job().writeReminders(await branchId(), TODAY);

    const board = (await read("/v1/admin/reports/dashboard?range=today").expect(200)).body as Dashboard;
    expect(board.money.overdue).toBe(1);
    expect(board.money.dueSoon).toBe(1);
    expect(board.money.overduePaisa).toBe(50_000);
    expect(board.money.worries).toHaveLength(2);
  });
});

/* ====================================================== profit (AC-5.1-3) */

describe("what is left at the end", () => {
  /**
   * The fixture, worked out by hand.
   *
   *   takings      3 orders today   400000 + 250000 + 150000  = 800000
   *   drinks cost  the same three    80000 +  50000 +  30000  = 160000
   *   bills        rent + lights    500000 +  45000           = 545000
   *   a stock bill                  300000, and counts nowhere: the drinks' own
   *                                 cost already has the coffee in it
   *   a draft                        90000, and counts nowhere until confirmed
   *   a cancelled order             700000, and counts nowhere
   *
   *   gross  = 800000 - 160000 = 640000
   *   net    = 640000 - 545000 =  95000
   *   margin = 95000 / 800000  =  11.9%
   */
  async function fixture(): Promise<void> {
    await order({ total: 400_000, at: at(TODAY, 9), costPaisa: 80_000 });
    await order({ total: 250_000, at: at(TODAY, 10), costPaisa: 50_000 });
    await order({ total: 150_000, at: at(TODAY, 11), costPaisa: 30_000 });
    await order({ total: 700_000, at: at(TODAY, 12), status: "CANCELLED", costPaisa: 140_000 });
    await bill({ amountPaisa: 500_000, category: "RENT" });
    await bill({ amountPaisa: 45_000, category: "UTILITIES" });
    await bill({ amountPaisa: 300_000, category: "INVENTORY" });
    await bill({ amountPaisa: 90_000, category: "OTHER", status: "DRAFT" });
  }

  test("matches the sums worked out by hand — AC-5.1-3", async () => {
    await fixture();
    const view = (await read("/v1/admin/finance/profit?range=today").expect(200)).body as ProfitView;
    expect(view.profit.takingsPaisa).toBe(800_000);
    expect(view.profit.costOfDrinksPaisa).toBe(160_000);
    expect(view.profit.expensesPaisa).toBe(545_000);
    expect(view.profit.grossPaisa).toBe(640_000);
    expect(view.profit.netPaisa).toBe(95_000);
    expect(view.profit.marginPercent).toBe(11.9);
    expect(view.orders).toBe(3);
  });

  test("breaks the spending down, biggest first", async () => {
    await fixture();
    const view = (await read("/v1/admin/finance/profit?range=today").expect(200)).body as ProfitView;
    expect(view.spending).toEqual([
      { category: "RENT", amountPaisa: 500_000 },
      { category: "UTILITIES", amountPaisa: 45_000 },
    ]);
  });

  test("counts a draft once somebody confirms it", async () => {
    await fixture();
    const { expenses } = (await read("/v1/admin/finance/expenses?status=DRAFT").expect(200)).body as ExpenseList;
    await send("post", `/v1/admin/finance/expenses/${expenses[0]?.id}/confirm`).send({}).expect(201);
    const view = (await read("/v1/admin/finance/profit?range=today").expect(200)).body as ProfitView;
    // 545000 + 90000 = 635000, so what is left falls to 640000 - 635000 = 5000.
    expect(view.profit.expensesPaisa).toBe(635_000);
    expect(view.profit.netPaisa).toBe(5_000);
  });

  test("counts a bill on the day it was incurred, not the day it was paid", async () => {
    await order({ total: 800_000, at: at(TODAY, 9), costPaisa: 160_000 });
    const id = await bill({ amountPaisa: 545_000, category: "RENT", incurredOn: TODAY, dueOn: "2027-01-05" });
    // Paid three weeks later. Written straight in, because moving the clock
    // that far would expire the sign-in this test is holding.
    await database.db.expense.update({
      where: { id },
      data: { status: "PAID", paidOn: new Date("2027-01-10T00:00:00Z") },
    });

    const view = (await read("/v1/admin/finance/profit?range=today").expect(200)).body as ProfitView;
    expect(view.profit.expensesPaisa).toBe(545_000);
  });

  test("comes out a minus when the bills are bigger than the takings, and says so", async () => {
    await order({ total: 100_000, at: at(TODAY, 9), costPaisa: 40_000 });
    await bill({ amountPaisa: 500_000, category: "RENT" });
    const view = (await read("/v1/admin/finance/profit?range=today").expect(200)).body as ProfitView;
    expect(view.profit.netPaisa).toBe(-440_000);
    expect(view.profit.marginPercent).toBe(-440);
  });

  test("compares with the stretch before, which never shares a day", async () => {
    // Today: 800000 in. Yesterday, the day the "before" stretch covers: 300000.
    await order({ total: 800_000, at: at(TODAY, 9), costPaisa: 0 });
    await order({ total: 300_000, at: at("2026-12-22", 9), costPaisa: 0 });
    const view = (await read("/v1/admin/finance/profit?range=today").expect(200)).body as ProfitView;
    expect(view.profit.takingsPaisa).toBe(800_000);
    expect(view.before.takingsPaisa).toBe(300_000);
  });

  test("refuses a stretch longer than a year", async () => {
    await read("/v1/admin/finance/profit?range=custom&from=2024-01-01&to=2026-12-23").expect(400);
  });

  test("refuses a stretch that runs backwards", async () => {
    await read("/v1/admin/finance/profit?range=custom&from=2026-12-23&to=2026-12-01").expect(400);
  });
});

/* ==================================================== who may look (AC-5.1-4) */

describe("who may open the money screens", () => {
  const paths = [
    "/v1/admin/finance/cash-ups",
    "/v1/admin/finance/expenses",
    "/v1/admin/finance/rules",
    "/v1/admin/finance/reminders",
    "/v1/admin/finance/reconciliations",
    "/v1/admin/finance/profit?range=today",
  ];

  test("the super admin may read all of it", async () => {
    for (const path of paths) await read(path, "super_admin").expect(200);
  });

  test("a manager is refused every one of them — AC-5.1-4", async () => {
    for (const path of paths) await read(path, "manager").expect(403);
  });

  test("a cashier and the kitchen are refused too — AC-5.1-4", async () => {
    for (const role of ["cashier", "kitchen"]) {
      for (const path of paths) await read(path, role).expect(403);
    }
  });

  test("a manager cannot write a bill, count the till or read a file in — AC-5.1-4", async () => {
    await send("post", "/v1/admin/finance/expenses", "manager")
      .send({ category: "OTHER", amountPaisa: 1, incurredOn: TODAY })
      .expect(403);
    await send("post", "/v1/admin/finance/cash-ups", "manager").send({ onDay: TODAY, countedPaisa: 0 }).expect(403);
    await send("post", "/v1/admin/finance/reconciliations", "manager")
      .send({ provider: "JAZZCASH", filename: "a.csv", csv: "Transaction ID,Amount\nA,1" })
      .expect(403);
  });

  test("nobody at all gets in without signing in", async () => {
    for (const path of paths) await api().get(path).expect(401);
  });
});
