--  · Discount codes, and who used what.
-- Expand only: two new tables and one new nullable column on orders.

CREATE TYPE "CouponKind" AS ENUM ('PERCENT', 'FIXED', 'FREE_DELIVERY');
CREATE TYPE "CouponScope" AS ENUM ('ALL', 'CATEGORY', 'PRODUCT');

CREATE TABLE "coupons" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "CouponKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "minOrderPaisa" BIGINT NOT NULL DEFAULT 0,
    "maxDiscountPaisa" BIGINT,
    "totalCap" INTEGER,
    "perCustomerCap" INTEGER,
    "used" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "scope" "CouponScope" NOT NULL DEFAULT 'ALL',
    "categoryIds" UUID[],
    "productIds" UUID[],
    "firstOrderOnly" BOOLEAN NOT NULL DEFAULT false,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- One code per branch, and the column itself holds the tidied form, so a
-- lookup never has to lower-case a whole table to find one row.
CREATE UNIQUE INDEX "coupons_branchId_code_key" ON "coupons"("branchId", "code");
CREATE INDEX "coupons_branchId_isActive_endsAt_idx" ON "coupons"("branchId", "isActive", "endsAt");

ALTER TABLE "coupons" ADD CONSTRAINT "coupons_code_tidy"
  CHECK ("code" = upper("code") AND "code" !~ '\s' AND length("code") BETWEEN 3 AND 32);
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_in_order" CHECK ("endsAt" > "startsAt");
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_value_sane"
  CHECK (("kind" = 'PERCENT' AND "value" BETWEEN 1 AND 10000)
      OR ("kind" = 'FIXED' AND "value" > 0)
      OR ("kind" = 'FREE_DELIVERY' AND "value" = 0));
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_caps_positive"
  CHECK (("totalCap" IS NULL OR "totalCap" > 0) AND ("perCustomerCap" IS NULL OR "perCustomerCap" > 0));
-- This is the whole safety of the claim: a use is taken by raising "used"
-- only while it is still under the cap, so the count can never pass it.
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_used_within_cap"
  CHECK ("used" >= 0 AND ("totalCap" IS NULL OR "used" <= "totalCap"));
-- A code for named things has to name some.
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_scope_has_targets"
  CHECK (("scope" = 'ALL')
      OR ("scope" = 'CATEGORY' AND array_length("categoryIds", 1) > 0)
      OR ("scope" = 'PRODUCT' AND array_length("productIds", 1) > 0));
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "redemptions" (
    "id" UUID NOT NULL,
    "couponId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "discountPaisa" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "redemptions_pkey" PRIMARY KEY ("id")
);

-- One use per order, so a retry of the same order can never claim twice.
CREATE UNIQUE INDEX "redemptions_orderId_key" ON "redemptions"("orderId");
CREATE INDEX "redemptions_couponId_phoneE164_idx" ON "redemptions"("couponId", "phoneE164");
ALTER TABLE "redemptions" ADD CONSTRAINT "redemptions_couponId_fkey"
  FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "redemptions" ADD CONSTRAINT "redemptions_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "orders" ADD COLUMN "couponCode" TEXT;
