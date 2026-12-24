import { describe, expect, test } from "vitest";
import { CODE_ALPHABET, CODE_LENGTH, CODE_PATTERN, CODE_SPACE, codeSequence, normaliseCode, orderCode } from "../src/modules/orders/order-code.js";

/** Letters a person could mistake for a digit, or for each other, over the phone. */
const AMBIGUOUS = ["I", "L", "O", "U"];

describe("AC-3.1-3 order codes", () => {
  test("100,000 of them collide never and read unambiguously", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100_000; i++) {
      const code = orderCode(i);
      expect(CODE_PATTERN.test(code), `${code} is not SC- plus six Crockford characters`).toBe(true);
      expect(seen.has(code), `${code} came up twice`).toBe(false);
      seen.add(code);
    }
    expect(seen.size).toBe(100_000);
  }, 30_000);

  test("the alphabet leaves out every ambiguous letter", () => {
    for (const letter of AMBIGUOUS) expect(CODE_ALPHABET).not.toContain(letter);
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(new Set(CODE_ALPHABET).size).toBe(32);
  });

  test("every character of a code comes from that alphabet", () => {
    for (let i = 0; i < 2_000; i++) {
      for (const character of orderCode(i).slice(3)) expect(CODE_ALPHABET).toContain(character);
    }
  });

  test("a code gives nothing away about the order before it", () => {
    // Two orders in a row must not read as two codes in a row.
    let samePrefix = 0;
    for (let i = 0; i < 5_000; i++) {
      if (orderCode(i).slice(3, 7) === orderCode(i + 1).slice(3, 7)) samePrefix += 1;
    }
    expect(samePrefix, "consecutive orders are getting neighbouring codes").toBeLessThan(5);
  });

  test("a code reads back as the order it belongs to", () => {
    for (const sequence of [0, 1, 7, 12_345, 999_999, CODE_SPACE - 1]) {
      expect(codeSequence(orderCode(sequence))).toBe(sequence);
    }
  });

  test("the codes cycle rather than run out", () => {
    expect(orderCode(CODE_SPACE)).toBe(orderCode(0));
    expect(() => orderCode(-1)).toThrow(RangeError);
    expect(() => orderCode(1.5)).toThrow(RangeError);
  });

  test("the codes spread across the whole alphabet", () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 20_000; i++) {
      for (const character of orderCode(i).slice(3)) counts.set(character, (counts.get(character) ?? 0) + 1);
    }
    // 120,000 characters over 32 symbols is 3,750 each; a generator stuck on a
    // subset, or biased by a modulo, fails this long before it fails collisions.
    expect(counts.size).toBe(32);
    for (const [character, count] of counts) expect(count, `${character} came up ${count} times`).toBeGreaterThan(3_000);
  }, 20_000);

  test("a code is SC- and six characters", () => {
    expect(orderCode(42)).toHaveLength(3 + CODE_LENGTH);
    expect(orderCode(42).startsWith("SC-")).toBe(true);
  });
});

describe("reading a code back", () => {
  test.each([
    ["sc-7kq2mx", "SC-7KQ2MX"],
    ["7KQ2MX", "SC-7KQ2MX"],
    ["  SC-7KQ2MX  ", "SC-7KQ2MX"],
    ["SC7KQ2MX", "SC-7KQ2MX"],
  ])("%s is read as %s", (typed, expected) => {
    expect(normaliseCode(typed)).toBe(expected);
  });

  test.each([
    ["SC-I23456", "SC-123456"],
    ["SC-L23456", "SC-123456"],
    ["SC-O23456", "SC-023456"],
    ["SC-U23456", "SC-V23456"],
  ])("%s, typed with a letter that is not in the alphabet, is read as %s", (typed, expected) => {
    expect(normaliseCode(typed)).toBe(expected);
  });

  test.each(["", "SC-", "SC-12345", "SC-1234567", "nonsense"])("%s is not a code", (typed) => {
    expect(normaliseCode(typed)).toBeNull();
  });
});
