import { DomainError } from "./errors.js";

export type PhoneErrorCode = "EMPTY" | "NON_ASCII_DIGITS" | "NOT_A_PAKISTANI_MOBILE";

export class PhoneError extends DomainError<PhoneErrorCode> {
  override readonly name = "PhoneError";
}

/** A normalized number: `+92`, then a mobile number starting with 3. */
export const E164_PK_MOBILE = /^\+923\d{9}$/;

/**
 * Normalizes a Pakistani mobile number to E.164 (`+923001234567`).
 *
 * Accepts `03001234567`, `3001234567` and `+923001234567`, with spaces or dashes
 * anywhere. The phone is what a customer tracks an order with, so anything else
 * is rejected rather than guessed at.
 */
export function normalizePhone(input: string): string {
  const compact = input.replace(/[\s-]/g, "");
  if (compact === "") throw new PhoneError("EMPTY", "Enter a mobile number.");
  if (/(?![0-9])\p{Nd}/u.test(compact)) {
    throw new PhoneError("NON_ASCII_DIGITS", "Use the digits 0 to 9 for the mobile number.");
  }
  const number = /^(?:\+92|0)?(3[0-9]{9})$/.exec(compact)?.[1];
  if (!number) throw new PhoneError("NOT_A_PAKISTANI_MOBILE", "Enter a Pakistani mobile number, like 0300 1234567.");
  return `+92${number}`;
}
