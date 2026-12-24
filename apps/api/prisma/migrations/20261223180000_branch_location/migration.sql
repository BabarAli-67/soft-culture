-- Where the shop is, for delivery distances. Empty until the client gives the
-- address: delivery then answers "choose pickup" instead of a wrong fee.
ALTER TABLE "branches"
  ADD COLUMN "lat" DECIMAL(9,6),
  ADD COLUMN "lng" DECIMAL(9,6);

ALTER TABLE "branches"
  ADD CONSTRAINT "branches_position_check" CHECK (("lat" IS NULL) = ("lng" IS NULL)),
  ADD CONSTRAINT "branches_position_range_check" CHECK ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180);
