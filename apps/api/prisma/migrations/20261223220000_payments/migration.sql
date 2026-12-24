-- Payments (SC-3.4): one row for each try at paying, and the codes sent to phones
-- before a cash order.

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "provider" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "reference" TEXT,
    "providerTxnId" TEXT,
    "raw" JSONB,
    "flagReason" TEXT,
    "verifiedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phone_codes" (
    "id" UUID NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_reference_key" ON "payments"("reference");

-- CreateIndex
CREATE INDEX "payments_orderId_createdAt_idx" ON "payments"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_providerTxnId_key" ON "payments"("provider", "providerTxnId");

-- CreateIndex
CREATE INDEX "phone_codes_phoneE164_createdAt_idx" ON "phone_codes"("phoneE164", "createdAt");

-- CreateIndex
CREATE INDEX "phone_codes_createdAt_idx" ON "phone_codes"("createdAt");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot describe.
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amountPaisa_check" CHECK ("amountPaisa" >= 0),
  -- A provider's message finds its payment by our reference. Cash has no provider.
  ADD CONSTRAINT "payments_reference_check" CHECK (("provider" = 'COD') = ("reference" IS NULL)),
  -- An online payment is never PAID without the provider's own transaction id and a check of its message.
  ADD CONSTRAINT "payments_paid_check" CHECK (
    "provider" = 'COD' OR "status" <> 'PAID' OR ("providerTxnId" IS NOT NULL AND "verifiedAt" IS NOT NULL)
  ),
  ADD CONSTRAINT "payments_flagReason_check" CHECK ("status" <> 'FLAGGED' OR "flagReason" IS NOT NULL);

ALTER TABLE "phone_codes" ADD CONSTRAINT "phone_codes_attempts_check" CHECK ("attempts" BETWEEN 0 AND 3);
