import { describe, expect, test } from "vitest";
import { addPaisa, basisPointsOf, formatRs, MoneyError, rupees } from "../src/index.js";

const code = (value: string) => expect.objectContaining({ name: "MoneyError", code: value });

describe("formatRs", () => {
  test.each([
    [0, "Rs 0"],
    [5_000, "Rs 50"],
    [184_000, "Rs 1,840"],
    [123_456_700, "Rs 1,234,567"],
    [184_050, "Rs 1,840.50"],
    [184_005, "Rs 1,840.05"],
    [-5_000, "-Rs 50"],
  ])("%i paisa is %s", (paisa, text) => expect(formatRs(paisa)).toBe(text));

  test.each([0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("refuses %s", (paisa) =>
    expect(() => formatRs(paisa)).toThrow(code("NOT_WHOLE_PAISA")),
  );
});

test("rupees converts whole rupees only", () => {
  expect(rupees(650)).toBe(65_000);
  expect(() => rupees(6.5)).toThrow(code("NOT_WHOLE_PAISA"));
  expect(() => rupees(-1)).toThrow(code("NEGATIVE_AMOUNT"));
});

test("addPaisa adds amounts and refuses fractions, negatives and overflow", () => {
  expect(addPaisa([])).toBe(0);
  expect(addPaisa([100, 250])).toBe(350);
  expect(() => addPaisa([100, 0.1])).toThrow(code("NOT_WHOLE_PAISA"));
  expect(() => addPaisa([100, -1])).toThrow(code("NEGATIVE_AMOUNT"));
  expect(() => addPaisa([Number.MAX_SAFE_INTEGER, 1])).toThrow(code("NOT_WHOLE_PAISA"));
});

describe("basisPointsOf", () => {
  test.each([
    [100_000, 1_600, 16_000],
    [100_000, 0, 0],
    [1, 4_999, 0],
    [1, 5_000, 1],
    [3, 5_000, 2],
  ])("%i paisa at %i bps is %i, rounding half up", (paisa, bps, expected) =>
    expect(basisPointsOf(paisa, bps)).toBe(expected),
  );

  test("stays exact where float arithmetic would not", () => {
    // Math.round((paisa * bps) / 10_000) gives ...558 here.
    expect(basisPointsOf(9_007_199_254_740_984, 1_600)).toBe(1_441_151_880_758_557);
  });

  test.each([-1, 1.5])("refuses a rate of %s", (bps) => expect(() => basisPointsOf(100, bps)).toThrow(MoneyError));
});
