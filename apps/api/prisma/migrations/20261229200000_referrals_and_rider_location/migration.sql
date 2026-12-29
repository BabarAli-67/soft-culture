-- referrals + live rider map.

ALTER TABLE "customers"
  ADD COLUMN "referralCode"         TEXT,
  ADD COLUMN "referredByCustomerId" UUID,
  ADD COLUMN "signupIp"             TEXT,
  ADD COLUMN "signupDeviceId"       TEXT,
  ADD COLUMN "referralRewardedAt"   TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "customers_referral_code_unique"
  ON "customers"("referralCode")
  WHERE "referralCode" IS NOT NULL;
CREATE INDEX "customers_referred_by" ON "customers"("referredByCustomerId");

CREATE TABLE "rider_locations" (
  "riderId"   UUID           NOT NULL,
  "orderId"   UUID           NOT NULL,
  "lat"       DECIMAL(9, 6)  NOT NULL,
  "lng"       DECIMAL(9, 6)  NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "rider_locations_pkey" PRIMARY KEY ("riderId")
);
CREATE INDEX "rider_locations_order" ON "rider_locations"("orderId");
