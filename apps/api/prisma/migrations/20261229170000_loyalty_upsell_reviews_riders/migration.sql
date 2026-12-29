--  and loyalty stamps, upsell rules, reviews, riders, slot capacity.

ALTER TABLE "shop_settings"
  ADD COLUMN "stampsPerReward"    INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "loyaltyRewardPaisa" BIGINT  NOT NULL DEFAULT 50000,
  ADD COLUMN "slotCapacity"       INTEGER NOT NULL DEFAULT 4;

ALTER TABLE "orders"
  ADD COLUMN "riderId"        UUID,
  ADD COLUMN "loyaltyApplied" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "loyalty_entries" (
  "id"         UUID         NOT NULL,
  "customerId" UUID         NOT NULL,
  "branchId"   UUID         NOT NULL,
  "orderId"    UUID,
  "stamps"     INTEGER      NOT NULL,
  "reason"     TEXT         NOT NULL,
  "createdAt"  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "loyalty_entries_customerId_idx" ON "loyalty_entries"("customerId");
CREATE INDEX "loyalty_entries_orderId_idx" ON "loyalty_entries"("orderId");
ALTER TABLE "loyalty_entries"
  ADD CONSTRAINT "loyalty_entries_customer_fk"
  FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "upsell_rules" (
  "id"                 UUID           NOT NULL,
  "branchId"           UUID           NOT NULL,
  "triggerProductId"   UUID,
  "triggerCategoryId"  UUID,
  "suggestedProductId" UUID           NOT NULL,
  "pricePaisa"         BIGINT         NOT NULL,
  "enabled"            BOOLEAN        NOT NULL DEFAULT true,
  "createdAt"          TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "upsell_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "upsell_rules_one_trigger" CHECK (
    ("triggerProductId" IS NOT NULL AND "triggerCategoryId" IS NULL)
    OR ("triggerProductId" IS NULL AND "triggerCategoryId" IS NOT NULL)
  )
);
CREATE INDEX "upsell_rules_branchId_enabled_idx" ON "upsell_rules"("branchId", "enabled");

CREATE TABLE "order_reviews" (
  "id"        UUID           NOT NULL,
  "orderId"   UUID           NOT NULL,
  "branchId"  UUID           NOT NULL,
  "productId" UUID           NOT NULL,
  "stars"     SMALLINT       NOT NULL,
  "comment"   TEXT,
  "approved"  BOOLEAN        NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_reviews_stars_range" CHECK ("stars" BETWEEN 1 AND 5)
);
CREATE UNIQUE INDEX "order_reviews_orderId_key" ON "order_reviews"("orderId");
CREATE INDEX "order_reviews_branchId_approved_idx" ON "order_reviews"("branchId", "approved");
CREATE INDEX "order_reviews_productId_approved_idx" ON "order_reviews"("productId", "approved");
ALTER TABLE "order_reviews"
  ADD CONSTRAINT "order_reviews_order_fk"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "riders" (
  "id"        UUID           NOT NULL,
  "branchId"  UUID           NOT NULL,
  "name"      TEXT           NOT NULL,
  "phoneE164" TEXT           NOT NULL,
  "active"    BOOLEAN        NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "riders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "riders_branchId_phoneE164_key" ON "riders"("branchId", "phoneE164");
CREATE INDEX "riders_branchId_active_idx" ON "riders"("branchId", "active");
ALTER TABLE "riders"
  ADD CONSTRAINT "riders_branch_fk"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rider_sessions" (
  "id"         UUID           NOT NULL,
  "riderId"    UUID           NOT NULL,
  "tokenHash"  TEXT           NOT NULL,
  "createdAt"  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt"  TIMESTAMPTZ(3) NOT NULL,
  "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rider_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rider_sessions_tokenHash_key" ON "rider_sessions"("tokenHash");
CREATE INDEX "rider_sessions_riderId_idx" ON "rider_sessions"("riderId");
CREATE INDEX "rider_sessions_expiresAt_idx" ON "rider_sessions"("expiresAt");
ALTER TABLE "rider_sessions"
  ADD CONSTRAINT "rider_sessions_rider_fk"
  FOREIGN KEY ("riderId") REFERENCES "riders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_rider_fk"
  FOREIGN KEY ("riderId") REFERENCES "riders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "orders_riderId_idx" ON "orders"("riderId");
