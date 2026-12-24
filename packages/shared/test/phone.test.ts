import { describe, expect, test } from "vitest";
import { E164_PK_MOBILE, normalizePhone } from "../src/index.js";

const code = (value: string) => expect.objectContaining({ name: "PhoneError", code: value });

describe("normalizePhone", () => {
  test.each(["0300-1234567", "03001234567", "3001234567", "+923001234567", "+92 300 1234567", " 0300 - 123 45 67 ", "+92-300-1234567"])(
    "accepts %j",
    (input) => {
      expect(normalizePhone(input)).toBe("+923001234567");
      expect(normalizePhone(input)).toMatch(E164_PK_MOBILE);
    },
  );

  test("normalizing twice changes nothing", () => expect(normalizePhone(normalizePhone("0345 9876543"))).toBe("+923459876543"));

  test.each(["", "   ", "--"])("%j is empty", (input) => expect(() => normalizePhone(input)).toThrow(code("EMPTY")));

  test.each(["۰۳۰۰۱۲۳۴۵۶۷", "٠٣٠٠١٢٣٤٥٦٧", "0300123456７"])("%j has non-ASCII digits", (input) =>
    expect(() => normalizePhone(input)).toThrow(code("NON_ASCII_DIGITS")),
  );

  test.each([
    ["one digit short", "0300123456"],
    ["one digit long", "030012345678"],
    ["a landline", "042 35761234"],
    ["another country", "+14155550123"],
    ["+92 and a leading zero", "+9203001234567"],
    ["92 without the plus", "923001234567"],
    ["0092", "00923001234567"],
    ["letters", "0300-CALLNOW"],
    ["dots", "0300.1234567"],
    ["a second number", "03001234567,03007654321"],
  ])("rejects %s", (_, input) => expect(() => normalizePhone(input)).toThrow(code("NOT_A_PAKISTANI_MOBILE")));
});
