-- Why a payment did not go through, in the same words whichever company refused it.
-- Only a failed payment carries one, and a failed one always does.
ALTER TABLE "payments" ADD COLUMN "declineReason" TEXT;

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_decline_reason_only_when_failed"
  CHECK (("status" = 'FAILED') = ("declineReason" IS NOT NULL));
