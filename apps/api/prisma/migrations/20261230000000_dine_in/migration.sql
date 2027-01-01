-- Adds dine-in as a first-class order type, the table number carried on the
-- order, and the shop-wide table count so staff can turn dine-in on or off.

ALTER TYPE "OrderType" ADD VALUE IF NOT EXISTS 'DINE_IN';

ALTER TABLE "Order"
  ADD COLUMN "tableNumber" INTEGER;

ALTER TABLE "ShopSettings"
  ADD COLUMN "tableCount" INTEGER NOT NULL DEFAULT 0;
