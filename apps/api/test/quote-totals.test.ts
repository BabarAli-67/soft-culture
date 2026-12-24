import fc from "fast-check";
import { orderTotals } from "@sc/shared";
import { describe, expect, test } from "vitest";

/**
 * The formula is MASTER_SPEC §6.5: total = Σ lines − discount + delivery + tax,
 * with tax worked out on everything before it and rounded half-up. These
 * properties hold for any cart the quote can produce, not only the ones a test
 * happens to write down.
 */

/** Paisa amounts a real shop could see: up to Rs 100,000 a line. */
const paisa = fc.integer({ min: 0, max: 10_000_000 });
const lines = fc.array(paisa, { minLength: 1, maxLength: 50 });
const taxBps = fc.integer({ min: 0, max: 10_000 });

describe("AC-3.1-2 what a total always is", () => {
  test("it is exactly the lines, less the discount, plus delivery and tax", () => {
    fc.assert(
      fc.property(lines, paisa, taxBps, fc.integer({ min: 0, max: 100 }), (linePaisa, deliveryFeePaisa, bps, discountPercent) => {
        const subtotal = linePaisa.reduce((sum, amount) => sum + amount, 0);
        const discountPaisa = Math.floor((subtotal * discountPercent) / 100);
        const totals = orderTotals({ linePaisa, discountPaisa, deliveryFeePaisa, taxBps: bps });

        expect(totals.subtotalPaisa).toBe(subtotal);
        expect(totals.totalPaisa).toBe(totals.subtotalPaisa - totals.discountPaisa + totals.deliveryFeePaisa + totals.taxPaisa);
      }),
      { numRuns: 2_000 },
    );
  });

  test("no figure in it is ever negative", () => {
    fc.assert(
      fc.property(lines, paisa, taxBps, (linePaisa, deliveryFeePaisa, bps) => {
        const totals = orderTotals({ linePaisa, discountPaisa: 0, deliveryFeePaisa, taxBps: bps });
        for (const [name, amount] of Object.entries(totals)) expect(amount, `${name} is negative`).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 2_000 },
    );
  });

  test("every figure is whole paisa", () => {
    fc.assert(
      fc.property(lines, paisa, taxBps, (linePaisa, deliveryFeePaisa, bps) => {
        const totals = orderTotals({ linePaisa, discountPaisa: 0, deliveryFeePaisa, taxBps: bps });
        for (const amount of Object.values(totals)) expect(Number.isInteger(amount)).toBe(true);
      }),
      { numRuns: 1_000 },
    );
  });

  test("a bigger cart never costs less", () => {
    fc.assert(
      fc.property(lines, paisa, taxBps, (linePaisa, extra, bps) => {
        const before = orderTotals({ linePaisa, discountPaisa: 0, deliveryFeePaisa: 0, taxBps: bps });
        const after = orderTotals({ linePaisa: [...linePaisa, extra], discountPaisa: 0, deliveryFeePaisa: 0, taxBps: bps });
        expect(after.totalPaisa).toBeGreaterThanOrEqual(before.totalPaisa);
      }),
      { numRuns: 1_000 },
    );
  });

  test("a discount of the whole subtotal leaves only delivery and its tax", () => {
    fc.assert(
      fc.property(lines, paisa, taxBps, (linePaisa, deliveryFeePaisa, bps) => {
        const subtotal = linePaisa.reduce((sum, amount) => sum + amount, 0);
        const totals = orderTotals({ linePaisa, discountPaisa: subtotal, deliveryFeePaisa, taxBps: bps });
        expect(totals.totalPaisa).toBe(deliveryFeePaisa + totals.taxPaisa);
      }),
      { numRuns: 1_000 },
    );
  });

  test("a discount larger than the cart is refused rather than paid out", () => {
    expect(() => orderTotals({ linePaisa: [1_000], discountPaisa: 1_001, deliveryFeePaisa: 0, taxBps: 0 })).toThrow();
  });

  test("tax is rounded half-up, on everything before it", () => {
    // 1,000 paisa at 1,250 bps is exactly 125; 1,001 at 1,250 is 125.125 -> 125.
    expect(orderTotals({ linePaisa: [1_000], discountPaisa: 0, deliveryFeePaisa: 0, taxBps: 1_250 }).taxPaisa).toBe(125);
    // 100 at 50 bps is 0.5, which goes up.
    expect(orderTotals({ linePaisa: [100], discountPaisa: 0, deliveryFeePaisa: 0, taxBps: 50 }).taxPaisa).toBe(1);
    // Delivery is taxed with the rest.
    expect(orderTotals({ linePaisa: [1_000], discountPaisa: 0, deliveryFeePaisa: 1_000, taxBps: 1_000 }).taxPaisa).toBe(200);
  });

  test("no tax means the total is the cart plus delivery", () => {
    fc.assert(
      fc.property(lines, paisa, (linePaisa, deliveryFeePaisa) => {
        const totals = orderTotals({ linePaisa, discountPaisa: 0, deliveryFeePaisa, taxBps: 0 });
        expect(totals.taxPaisa).toBe(0);
        expect(totals.totalPaisa).toBe(totals.subtotalPaisa + deliveryFeePaisa);
      }),
      { numRuns: 500 },
    );
  });
});
