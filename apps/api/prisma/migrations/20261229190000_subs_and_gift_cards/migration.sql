-- subscriptions and gift cards.

CREATE TABLE "subscription_plans" (
  "id"           UUID           NOT NULL,
  "branchId"     UUID           NOT NULL,
  "slug"         TEXT           NOT NULL,
  "name"         TEXT           NOT NULL,
  "description"  TEXT           NOT NULL,
  "kind"         TEXT           NOT NULL,
  "pricePaisa"   BIGINT         NOT NULL,
  "periodDays"   INTEGER        NOT NULL,
  "cupsIncluded" INTEGER,
  "autoCharge"   BOOLEAN        NOT NULL DEFAULT false,
  "isActive"     BOOLEAN        NOT NULL DEFAULT true,
  "createdAt"    TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscription_plans_kind_valid" CHECK ("kind" IN ('BEANS', 'CUPS')),
  CONSTRAINT "subscription_plans_cups_match_kind" CHECK (
    ("kind" = 'CUPS' AND "cupsIncluded" IS NOT NULL AND "cupsIncluded" > 0)
    OR ("kind" <> 'CUPS' AND "cupsIncluded" IS NULL)
  )
);
CREATE UNIQUE INDEX "subscription_plans_branch_slug" ON "subscription_plans"("branchId", "slug");
CREATE INDEX "subscription_plans_branch_active" ON "subscription_plans"("branchId", "isActive");

CREATE TABLE "subscriptions" (
  "id"            UUID           NOT NULL,
  "branchId"      UUID           NOT NULL,
  "customerId"    UUID           NOT NULL,
  "planId"        UUID           NOT NULL,
  "status"        TEXT           NOT NULL DEFAULT 'ACTIVE',
  "startedAt"     TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "periodEndsAt" TIMESTAMPTZ(3) NOT NULL,
  "nextRenewalAt" TIMESTAMPTZ(3),
  "cupsRemaining" INTEGER,
  "autoRenew"     BOOLEAN        NOT NULL DEFAULT true,
  "createdAt"     TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscriptions_status_valid" CHECK ("status" IN ('ACTIVE', 'CANCELLED', 'EXPIRED')),
  CONSTRAINT "subscriptions_cups_non_negative" CHECK ("cupsRemaining" IS NULL OR "cupsRemaining" >= 0)
);
CREATE INDEX "subscriptions_customer" ON "subscriptions"("customerId");
CREATE INDEX "subscriptions_branch_status" ON "subscriptions"("branchId", "status");
ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_plan_fk"
  FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "gift_cards" (
  "id"                 UUID           NOT NULL,
  "branchId"           UUID           NOT NULL,
  "code"               TEXT           NOT NULL,
  "pinHash"            TEXT           NOT NULL,
  "initialPaisa"       BIGINT         NOT NULL,
  "balancePaisa"       BIGINT         NOT NULL,
  "status"             TEXT           NOT NULL DEFAULT 'ACTIVE',
  "expiresAt"          TIMESTAMPTZ(3) NOT NULL,
  "buyerPhoneE164"     TEXT,
  "recipientPhoneE164" TEXT,
  "failedAttempts"     INTEGER        NOT NULL DEFAULT 0,
  "lockedUntil"        TIMESTAMPTZ(3),
  "createdAt"          TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "gift_cards_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "gift_cards_balance_non_negative" CHECK ("balancePaisa" >= 0),
  CONSTRAINT "gift_cards_status_valid" CHECK ("status" IN ('ACTIVE', 'EXPIRED', 'EXHAUSTED', 'CANCELLED'))
);
CREATE UNIQUE INDEX "gift_cards_branch_code" ON "gift_cards"("branchId", "code");
CREATE INDEX "gift_cards_branch_status" ON "gift_cards"("branchId", "status");

CREATE TABLE "gift_card_entries" (
  "id"          UUID           NOT NULL,
  "cardId"      UUID           NOT NULL,
  "orderId"     UUID,
  "amountPaisa" BIGINT         NOT NULL,
  "reason"      TEXT           NOT NULL,
  "createdAt"   TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gift_card_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "gift_card_entries_card" ON "gift_card_entries"("cardId");
CREATE INDEX "gift_card_entries_order" ON "gift_card_entries"("orderId");
ALTER TABLE "gift_card_entries"
  ADD CONSTRAINT "gift_card_entries_card_fk"
  FOREIGN KEY ("cardId") REFERENCES "gift_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
