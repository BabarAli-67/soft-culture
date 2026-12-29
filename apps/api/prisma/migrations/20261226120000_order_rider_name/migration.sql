-- The name of whoever is taking the order out, written on the order itself.
-- A stop-gap until  gives riders records of their own: nullable, so every
-- order that already exists stays valid and nothing has to be back-filled.
ALTER TABLE "orders" ADD COLUMN "riderName" TEXT;

-- Only a delivery can have a rider, and a name that is only spaces is not a name.
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_rider_name_check"
  CHECK ("riderName" IS NULL OR (btrim("riderName") <> '' AND "type" = 'DELIVERY'));
