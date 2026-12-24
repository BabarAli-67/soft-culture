-- CreateEnum
CREATE TYPE "OrderType" AS ENUM ('DELIVERY', 'PICKUP');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'PLACED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP', 'CANCELLED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID', 'PAID', 'FAILED', 'FLAGGED', 'COD_PENDING', 'COLLECTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('COD', 'JAZZCASH', 'EASYPAISA', 'CARD');

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "type" "OrderType" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "paymentMethod" "PaymentMethod" NOT NULL,
    "subtotalPaisa" BIGINT NOT NULL,
    "discountPaisa" BIGINT NOT NULL DEFAULT 0,
    "deliveryFeePaisa" BIGINT NOT NULL DEFAULT 0,
    "taxPaisa" BIGINT NOT NULL DEFAULT 0,
    "totalPaisa" BIGINT NOT NULL,
    "distanceKm" DECIMAL(6,2),
    "address" JSONB,
    "lat" DECIMAL(9,6),
    "lng" DECIMAL(9,6),
    "scheduledFor" TIMESTAMPTZ(3),
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "placedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "nameSnapshot" TEXT NOT NULL,
    "unitPricePaisa" BIGINT NOT NULL,
    "qty" INTEGER NOT NULL,
    "lineTotalPaisa" BIGINT NOT NULL,
    "note" TEXT,
    "optionsSnapshot" JSONB NOT NULL,
    "materialsSnapshot" JSONB,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_add_ons" (
    "id" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "optionId" UUID NOT NULL,
    "nameSnapshot" TEXT NOT NULL,
    "pricePaisa" BIGINT NOT NULL,

    CONSTRAINT "order_item_add_ons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_history" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "from" "OrderStatus",
    "to" "OrderStatus" NOT NULL,
    "actorId" UUID,
    "reason" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "responseJson" JSONB NOT NULL,
    "statusCode" INTEGER NOT NULL DEFAULT 200,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "customers_branchId_phoneE164_key" ON "customers"("branchId", "phoneE164");

-- CreateIndex
CREATE UNIQUE INDEX "customers_branchId_id_key" ON "customers"("branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_code_key" ON "orders"("code");

-- CreateIndex
CREATE INDEX "orders_branchId_status_createdAt_idx" ON "orders"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "orders_branchId_createdAt_idx" ON "orders"("branchId", "createdAt");

-- CreateIndex
CREATE INDEX "order_items_orderId_idx" ON "order_items"("orderId");

-- CreateIndex
CREATE INDEX "order_items_productId_idx" ON "order_items"("productId");

-- CreateIndex
CREATE INDEX "order_item_add_ons_optionId_idx" ON "order_item_add_ons"("optionId");

-- CreateIndex
CREATE UNIQUE INDEX "order_item_add_ons_orderItemId_optionId_key" ON "order_item_add_ons"("orderItemId", "optionId");

-- CreateIndex
CREATE INDEX "order_status_history_orderId_at_idx" ON "order_status_history"("orderId", "at");

-- CreateIndex
CREATE INDEX "idempotency_keys_expiresAt_idx" ON "idempotency_keys"("expiresAt");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_branchId_customerId_fkey" FOREIGN KEY ("branchId", "customerId") REFERENCES "customers"("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_add_ons" ADD CONSTRAINT "order_item_add_ons_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules Prisma cannot describe (MASTER_SPEC 6.4). Money is never negative, a
-- discount never exceeds the lines, and the total is exactly the formula in
-- 6.5: sum of lines - discount + delivery + tax.
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_money_check" CHECK (
    "subtotalPaisa" >= 0 AND "discountPaisa" >= 0 AND "deliveryFeePaisa" >= 0 AND "taxPaisa" >= 0 AND "totalPaisa" >= 0
  ),
  ADD CONSTRAINT "orders_discount_check" CHECK ("discountPaisa" <= "subtotalPaisa"),
  ADD CONSTRAINT "orders_total_check" CHECK (
    "totalPaisa" = "subtotalPaisa" - "discountPaisa" + "deliveryFeePaisa" + "taxPaisa"
  ),
  ADD CONSTRAINT "orders_code_check" CHECK ("code" ~ '^SC-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{6}$'),
  ADD CONSTRAINT "orders_distanceKm_check" CHECK ("distanceKm" IS NULL OR "distanceKm" >= 0),
  ADD CONSTRAINT "orders_version_check" CHECK ("version" >= 1),
  -- A delivery knows where it is going; a pickup has no address to go to.
  ADD CONSTRAINT "orders_delivery_address_check" CHECK (
    ("type" = 'DELIVERY' AND "address" IS NOT NULL AND "lat" IS NOT NULL AND "lng" IS NOT NULL)
    OR ("type" = 'PICKUP' AND "address" IS NULL AND "lat" IS NULL AND "lng" IS NULL)
  );

ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_money_check" CHECK ("unitPricePaisa" >= 0 AND "lineTotalPaisa" >= 0),
  ADD CONSTRAINT "order_items_qty_check" CHECK ("qty" BETWEEN 1 AND 20),
  ADD CONSTRAINT "order_items_lineTotal_check" CHECK ("lineTotalPaisa" = "unitPricePaisa" * "qty");

ALTER TABLE "order_item_add_ons" ADD CONSTRAINT "order_item_add_ons_pricePaisa_check" CHECK ("pricePaisa" >= 0);

-- The first row of an order's history has no status before it; every later one does.
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_move_check" CHECK ("from" IS NULL OR "from" <> "to");

-- Where order codes come from. The generator turns a number from this sequence
-- into six Crockford base32 characters, one code per number, so two servers
-- taking orders at the same moment can never land on the same code.
CREATE SEQUENCE IF NOT EXISTS "order_code_seq" AS BIGINT START 1 CYCLE MAXVALUE 1073741823;
