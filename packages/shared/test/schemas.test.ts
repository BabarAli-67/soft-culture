import { describe, expect, test } from "vitest";
import type { z } from "zod";
import * as shared from "../src/index.js";

const id = (n: number) => `01890a5d-ac96-774b-bcce-${String(n).padStart(12, "0")}`;
const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;

const product = {
  id: id(1),
  slug: "iced-spanish-latte",
  name: "Iced Spanish Latte",
  description: "",
  basePricePaisa: 65_000,
  tags: ["bestseller"],
  temperature: "ICED",
  caffeine: true,
  imageUrl: "/images/product-spanish-latte.jpg",
  isFeatured: true,
  soldOut: false,
  groups: [
    { id: id(2), name: "Milk", type: "SINGLE", min: 1, max: 1, required: true, options: [{ id: id(3), name: "Oat", pricePaisa: 12_000, isAvailable: true }] },
  ],
};
const line = { productId: id(1), optionIds: [id(3)], qty: 2 };
const pin = { lat: 31.52, lng: 74.35 };

describe("menu and product", () => {
  test("a parsed product can be priced directly", () => {
    const menu = shared.menuResponseSchema.parse({ categories: [{ id: id(9), slug: "iced-coffee", name: "Iced Coffee", products: [product] }] });
    const products = menu.categories.flatMap((category) => category.products);
    expect(products.map((parsed) => shared.linePrice(parsed, [id(3)], 2))).toEqual([154_000]);
    expect(accepts(shared.productResponseSchema, { ...product, category: { id: id(9), slug: "iced-coffee", name: "Iced Coffee" } })).toBe(true);
  });

  const [group] = product.groups;
  test.each([
    ["a fractional price", { ...product, basePricePaisa: 650.5 }],
    ["a negative price", { ...product, basePricePaisa: -1 }],
    ["a bad slug", { ...product, slug: "Iced Latte" }],
    ["an id that is not UUID v7", { ...product, id: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff" }],
    ["min above max", { ...product, groups: [{ ...group, type: "MULTI", min: 3, max: 2 }] }],
    ["a single group that allows two", { ...product, groups: [{ ...group, max: 2 }] }],
  ])("refuses %s", (_, value) => expect(accepts(shared.productSchema, value)).toBe(false));
});

describe("cart quote", () => {
  const request = (change: object) => ({ lines: [{ ...line, ...change }], fulfilment: { type: "PICKUP" } });
  test("accepts pickup and delivery", () => {
    expect(accepts(shared.cartQuoteRequestSchema, request({ note: "  less ice  " }))).toBe(true);
    expect(accepts(shared.cartQuoteRequestSchema, { lines: [line], fulfilment: { type: "DELIVERY", ...pin } })).toBe(true);
  });
  test.each([
    ["zero quantity", { qty: 0 }],
    ["negative quantity", { qty: -1 }],
    ["21 of one item", { qty: 21 }],
    ["a repeated option", { optionIds: [id(3), id(3)] }],
    ["a note over 140 characters", { note: "x".repeat(141) }],
  ])("refuses %s", (_, change) => expect(accepts(shared.cartQuoteRequestSchema, request(change))).toBe(false));
  test("refuses an empty cart, 51 lines, and delivery without a pin", () => {
    const pickup = { type: "PICKUP" };
    expect(accepts(shared.cartQuoteRequestSchema, { lines: [], fulfilment: pickup })).toBe(false);
    expect(accepts(shared.cartQuoteRequestSchema, { lines: Array(50).fill(line), fulfilment: pickup })).toBe(true);
    expect(accepts(shared.cartQuoteRequestSchema, { lines: Array(51).fill(line), fulfilment: pickup })).toBe(false);
    expect(accepts(shared.cartQuoteRequestSchema, { lines: [line], fulfilment: { type: "DELIVERY" } })).toBe(false);
  });
  test("the response carries what orderTotals returns", () => {
    const totals = shared.orderTotals({ linePaisa: [154_000], discountPaisa: 0, deliveryFeePaisa: 20_000, taxBps: 0 });
    const quoted = { productId: id(1), name: "Latte", options: [], unitPricePaisa: 77_000, qty: 2, lineTotalPaisa: 154_000 };
    expect(accepts(shared.cartQuoteResponseSchema, { lines: [quoted], ...totals, changes: [{ line: 0, fromPaisa: 70_000, toPaisa: 77_000 }] })).toBe(true);
  });
});

test("a delivery quote has a fee only when in range", () => {
  const distance = { distanceKm: 3.4, maxRadiusKm: 8 };
  expect(accepts(shared.deliveryQuoteResponseSchema, { inRange: true, feePaisa: 20_000, ...distance })).toBe(true);
  expect(accepts(shared.deliveryQuoteResponseSchema, { inRange: false, feePaisa: null, ...distance })).toBe(true);
  expect(accepts(shared.deliveryQuoteResponseSchema, { inRange: false, feePaisa: 20_000, ...distance })).toBe(false);
  expect(accepts(shared.deliveryQuoteRequestSchema, { lat: 91, lng: 0 })).toBe(false);
});

describe("order create", () => {
  const order = {
    contact: { name: " Ayesha ", phone: "0300-1234567" },
    fulfilment: { type: "DELIVERY", address: "12 Main Boulevard", ...pin },
    lines: [line],
    paymentMethod: "COD",
    reviewedTotalPaisa: 174_000,
  };
  test("normalizes the phone and trims the name", () =>
    expect(shared.orderCreateRequestSchema.parse(order).contact).toEqual({ name: "Ayesha", phone: "+923001234567" }));
  test("a bad phone gives the customer-facing message and the reason", () => {
    const result = shared.orderCreateRequestSchema.safeParse({ ...order, contact: { name: "A", phone: "12345" } });
    expect(result.error?.issues[0]).toMatchObject({ path: ["contact", "phone"], message: expect.stringContaining("Pakistani mobile"), params: { reason: "NOT_A_PAKISTANI_MOBILE" } });
  });
  test("refuses delivery without an address, and unknown payment methods", () => {
    expect(accepts(shared.orderCreateRequestSchema, { ...order, fulfilment: { type: "DELIVERY", address: " ", ...pin } })).toBe(false);
    expect(accepts(shared.orderCreateRequestSchema, { ...order, paymentMethod: "CHEQUE" })).toBe(false);
  });
  test.each([{ next: "NONE" }, { next: "REDIRECT", url: "https://pay.example/1" }, { next: "FORM_POST", url: "https://pay.example/1", fields: { hash: "x" } }])(
    "accepts the $next payment step",
    (payment) =>
      expect(accepts(shared.orderCreateResponseSchema, { code: "SC-7K2M9X", status: "PLACED", paymentStatus: "COD_PENDING", totalPaisa: 1, payment })).toBe(true),
  );
  test("the idempotency key is a UUID", () => {
    expect(accepts(shared.idempotencyKeySchema, "6f9619ff-8b86-4d01-b42d-00cf4fc964ff")).toBe(true);
    expect(accepts(shared.idempotencyKeySchema, "retry-1")).toBe(false);
  });
});

test("tracking takes a code in any case, but not letters Crockford leaves out", () => {
  expect(shared.trackingRequestSchema.parse({ code: " sc-7k2m9x ", phone: "+92 300 1234567" })).toEqual({ code: "SC-7K2M9X", phone: "+923001234567" });
  for (const code of ["SC-7K2M9", "SC-7K2M9XX", "SC-ILOU00", "7K2M9X"]) expect(accepts(shared.orderCodeSchema, code), code).toBe(false);
  const tracked = {
    code: "SC-7K2M9X", type: "PICKUP", status: "READY", paymentMethod: "COD", paymentStatus: "COD_PENDING",
    createdAt: "2026-12-22T09:00:00Z", subtotalPaisa: 65_000, discountPaisa: 0, deliveryFeePaisa: 0, taxPaisa: 0, totalPaisa: 65_000,
    items: [{ name: "Latte", options: ["Oat"], qty: 1, lineTotalPaisa: 65_000 }],
    timeline: [{ status: "PLACED", at: "2026-12-22T09:00:00Z" }],
    trackingToken: "t", tokenExpiresAt: "2026-12-22T09:15:00Z",
  };
  expect(accepts(shared.trackingResponseSchema, tracked)).toBe(true);
  // The pass and when it runs out are the whole point of this answer.
  for (const field of ["trackingToken", "tokenExpiresAt", "timeline"] as const) {
    expect(accepts(shared.trackingResponseSchema, { ...tracked, [field]: undefined }), field).toBe(false);
  }
});

test("shop status times need a time zone", () => {
  const closed = { isOpen: false, reason: "HOURS", busyEtaMinutes: 0 };
  expect(accepts(shared.shopStatusResponseSchema, { ...closed, nextOpenAt: "2026-12-23T08:00:00+05:00" })).toBe(true);
  expect(accepts(shared.shopStatusResponseSchema, { ...closed, nextOpenAt: "2026-12-23T08:00:00" })).toBe(false);
});

test("a staff sign-in tidies the email and never trusts the password's length", () => {
  expect(shared.adminLoginRequestSchema.parse({ email: "  Mina@Example.COM ", password: "x" })).toEqual({ email: "mina@example.com", password: "x" });
  for (const email of ["mina", "mina@", "@example.com", ""]) {
    expect(accepts(shared.adminLoginRequestSchema, { email, password: "a-long-enough-password" }), email).toBe(false);
  }
  // An empty password is a wrong password, not a different kind of answer.
  expect(accepts(shared.adminLoginRequestSchema, { email: "mina@example.com", password: "" })).toBe(false);
});

test("who is signed in carries a known role and only rights the code knows", () => {
  const user = { id: "0193f0f0-0000-7000-8000-000000000001", email: "mina@example.com", name: "Mina", role: "manager", permissions: ["orders.view"], permissionVersion: 1 };
  expect(accepts(shared.staffUserSchema, user)).toBe(true);
  expect(accepts(shared.staffUserSchema, { ...user, role: "owner" })).toBe(false);
  expect(accepts(shared.staffUserSchema, { ...user, permissions: ["orders.explode"] })).toBe(false);
  expect(accepts(shared.staffUserSchema, { ...user, permissionVersion: 0 })).toBe(true);
  expect(accepts(shared.staffUserSchema, { ...user, permissionVersion: -1 })).toBe(false);
  expect(accepts(shared.adminLoginResponseSchema, { accessToken: "t", expiresInSeconds: 900, user })).toBe(true);
  // The refresh pass belongs in the cookie, so it is not part of the answer.
  expect(Object.keys(shared.adminLoginResponseSchema.parse({ accessToken: "t", expiresInSeconds: 900, user }))).toEqual(["accessToken", "expiresInSeconds", "user"]);
});

test("checking a phone code needs six digits and a real number", () => {
  expect(shared.otpVerifyRequestSchema.parse({ phone: "0300 1234567", code: " 123456 " })).toEqual({ phone: "+923001234567", code: "123456" });
  for (const code of ["12345", "1234567", "12345a", ""]) expect(accepts(shared.otpVerifyRequestSchema, { phone: "+923001234567", code }), code).toBe(false);
  expect(accepts(shared.otpVerifyRequestSchema, { phone: "+15551234567", code: "123456" })).toBe(false);
});
