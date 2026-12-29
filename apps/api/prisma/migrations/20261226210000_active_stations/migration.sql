-- How many people are making drinks at once. The busy time the website shows is
-- divided by this, so it can never be zero or negative.
ALTER TABLE "shop_settings" ADD COLUMN "activeStations" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "shop_settings"
  ADD CONSTRAINT "shop_settings_active_stations_check" CHECK ("activeStations" >= 1);
