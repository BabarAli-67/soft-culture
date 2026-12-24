import type { DeclineReason } from "@sc/shared";

/** One plain sentence for each way a payment can fail. Shown to the customer. */
const SENTENCES: Record<DeclineReason, string> = {
  NO_MONEY: "There was not enough money in the account.",
  STOPPED_BY_CUSTOMER: "The payment was cancelled.",
  STOPPED_BY_BANK: "The bank did not allow this payment. Your bank can say why.",
  WRONG_DETAILS: "Some of the details were not right.",
  EXPIRED: "The payment page ran out of time.",
  LIMIT_REACHED: "This is over the limit on the account for now.",
  PROVIDER_DOWN: "The payment company had a problem at their end.",
  UNKNOWN: "The payment did not go through.",
};

/** Never names the provider or its codes: a customer can do nothing with those. */
export const declineMessage = (reason: DeclineReason | null): string => SENTENCES[reason ?? "UNKNOWN"];

/**
 * Turns a provider's own code into one of our reasons. Each provider gives the codes
 * it knows; anything else is UNKNOWN, which still reads sensibly to a customer.
 */
export const declineFrom =
  (codes: Readonly<Record<string, DeclineReason>>) =>
  (code: string | undefined): DeclineReason =>
    (code && codes[code]) || "UNKNOWN";
