--  · Holiday closures, the brand and outlet details, message templates,
-- the settings copy kept on each order, and the indexes the dashboard reads by.
-- Expand only: new tables and new nullable columns.

ALTER TABLE "shop_settings"
  ADD COLUMN "brandName" TEXT,
  ADD COLUMN "outletAddress" TEXT,
  ADD COLUMN "outletPhone" TEXT,
  ADD COLUMN "supportEmail" TEXT;

-- The rules this order was placed under, so it is always read back correctly.
ALTER TABLE "orders" ADD COLUMN "settingsSnapshot" JSONB;

CREATE TABLE "shop_closures" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shop_closures_pkey" PRIMARY KEY ("id")
);

-- A closure that ends before it starts would silently never apply.
ALTER TABLE "shop_closures" ADD CONSTRAINT "shop_closures_in_order" CHECK ("endsOn" >= "startsOn");
ALTER TABLE "shop_closures" ADD CONSTRAINT "shop_closures_has_reason" CHECK (length(btrim("reason")) > 0);
CREATE INDEX "shop_closures_branchId_startsOn_idx" ON "shop_closures"("branchId", "startsOn");
ALTER TABLE "shop_closures" ADD CONSTRAINT "shop_closures_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "message_templates" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "message_templates_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_has_body" CHECK (length(btrim("body")) > 0);
CREATE UNIQUE INDEX "message_templates_branchId_event_channel_key" ON "message_templates"("branchId", "event", "channel");
ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The dashboard asks for takings between two moments, by status, over and over.
-- These are the two shapes every one of its sums reads by.
CREATE INDEX "orders_branchId_placedAt_idx" ON "orders"("branchId", "placedAt");
CREATE INDEX "orders_branchId_status_placedAt_idx" ON "orders"("branchId", "status", "placedAt");
-- Top sellers group order lines by drink.
CREATE INDEX "order_items_productId_orderId_idx" ON "order_items"("productId", "orderId");
