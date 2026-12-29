import { describe, expect, it } from "vitest";
import { amountProblem, amountReason, lineCostPaisa, MOST_PER_LINE, smallestStep, tidyAmount } from "../src/units.js";

describe("amountProblem", () => {
  it("accepts a sensible amount in each unit", () => {
    expect(amountProblem(180, "ml")).toBeNull();
    expect(amountProblem(18.5, "g")).toBeNull();
    expect(amountProblem(2, "pcs")).toBeNull();
  });

  it("allows a negative amount, because an add-on can take something away", () => {
    expect(amountProblem(-180, "ml")).toBeNull();
  });

  it("refuses a part of a piece", () => {
    expect(amountProblem(1.5, "pcs")).toBe("WHOLE_PIECES_ONLY");
  });

  it("refuses more decimals than the kitchen can weigh", () => {
    expect(amountProblem(1.0001, "g")).toBe("TOO_PRECISE");
    expect(amountProblem(0.125, "g")).toBeNull();
  });

  it("refuses an amount that is not a number, or is far too big", () => {
    expect(amountProblem(Number.NaN, "g")).toBe("NOT_A_NUMBER");
    expect(amountProblem(Number.POSITIVE_INFINITY, "g")).toBe("NOT_A_NUMBER");
    expect(amountProblem(MOST_PER_LINE + 1, "g")).toBe("TOO_LARGE");
  });

  it("explains itself in the unit's own words", () => {
    expect(amountReason("WHOLE_PIECES_ONLY", "pcs")).toContain("whole");
    expect(amountReason("TOO_LARGE", "ml")).toContain("millilitres");
  });
});

describe("tidyAmount", () => {
  it("rounds onto the unit's own step", () => {
    expect(tidyAmount(0.1 + 0.2, "g")).toBe(0.3);
    expect(tidyAmount(2.4, "pcs")).toBe(2);
  });
});

describe("smallestStep", () => {
  it("is a whole piece, or a thousandth otherwise", () => {
    expect(smallestStep("pcs")).toBe(1);
    expect(smallestStep("ml")).toBe(0.001);
  });
});

describe("lineCostPaisa", () => {
  it("rounds up, and ignores which way the amount points", () => {
    expect(lineCostPaisa(18, 7)).toBe(126);
    expect(lineCostPaisa(0.5, 7)).toBe(4);
    expect(lineCostPaisa(-180, 2)).toBe(360);
  });
});
