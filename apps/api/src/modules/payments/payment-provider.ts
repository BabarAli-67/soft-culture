import type { DeclineReason, PaymentMethod, PaymentStep } from "@sc/shared";

/** One try at paying, as the provider needs to know it. */
export interface PaymentAttempt {
  /** Our own unique name for this try. The provider sends it back. */
  reference: string;
  orderCode: string;
  /** Always the total the server worked out. */
  amountPaisa: number;
  startedAt: Date;
  expiresAt: Date;
  /** Their id for this try, when one was already made. A provider that gives ids reuses it. */
  providerTxnId: string | null;
}

/** A request from a provider, or from a customer's browser coming back. */
export interface ProviderRequest {
  /** Already parsed: a form or JSON, depending on what the provider sends. */
  body: unknown;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  /** Exactly the bytes that arrived. Some providers sign these, not the parsed body. */
  raw: string;
}

/**
 * PENDING: not settled yet, another message will follow.
 * UNCLEAR: we cannot tell from this message, so a person has to look.
 */
export type PaymentOutcome = "PAID" | "FAILED" | "PENDING" | "UNCLEAR";

/** Why a payment did not go through, in words every provider shares. */
export type { DeclineReason } from "@sc/shared";

/** What a provider told us, after proving that it came from them. Null: the message did not say. */
export interface PaymentMessage {
  reference: string;
  outcome: PaymentOutcome;
  providerTxnId: string | null;
  amountPaisa: number | null;
  currency: string | null;
  orderCode: string | null;
  /** Only with FAILED. */
  decline: DeclineReason | null;
  /** The message, without passwords, card or ID numbers. For the database, never for the logs. */
  raw: Record<string, string>;
}

/** The message was not signed with our shared secret, or was changed on the way. */
export class BadSignatureError extends Error {
  override readonly name = "BadSignatureError";
}

/** The provider itself is unreachable or broken, so we could not start or check a payment. */
export class ProviderDownError extends Error {
  override readonly name = "ProviderDownError";
}

/**
 * What every payment company plugs into. A new one is a class with these members,
 * added to PAYMENT_PROVIDERS; nothing else has to change. Every provider must pass
 * the shared test suite in test/provider-conformance.test.ts.
 */
export interface PaymentProvider {
  readonly method: PaymentMethod;
  /** Its name in our own web addresses: /v1/webhooks/<slug>. */
  readonly slug: string;
  /** Whether its keys are set. If not, the checkout does not offer it. */
  readonly ready: boolean;
  newReference(now: Date): string;
  /** "Start a payment for this order." May call the provider, so it can fail or be slow. */
  start(attempt: PaymentAttempt): Promise<StartedPayment>;
  /** "Check this message really came from them." Throws BadSignatureError if it did not. */
  read(request: ProviderRequest): PaymentMessage;
  /**
   * Which payment a browser coming back belongs to. Nothing here is believed: it only
   * says which order to show, and which payment to ask the provider about.
   */
  referenceIn(request: ProviderRequest): string | null;
  /**
   * Asks the provider itself how a payment went. Used when a customer comes back
   * before the provider's own message arrives, or comes back unsigned.
   */
  confirm?(payment: PaymentRecord): Promise<PaymentMessage | null>;
  /** What they expect to hear back. */
  acknowledge(): Record<string, string>;
}

/** What a provider needs back from us to ask about a payment later. */
export interface PaymentRecord {
  reference: string | null;
  providerTxnId: string | null;
}

/** The result of starting a payment. */
export interface StartedPayment {
  step: PaymentStep;
  /** Their own id for it, when they give one before the customer pays. Saved at once. */
  providerTxnId?: string;
}

/** Injection token for the list of providers. */
export const PAYMENT_PROVIDERS = Symbol("PAYMENT_PROVIDERS");
