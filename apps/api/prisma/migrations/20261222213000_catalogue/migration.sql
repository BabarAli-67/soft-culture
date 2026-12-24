-- CreateEnum
CREATE TYPE "DeductionTrigger" AS ENUM ('ON_COMPLETED', 'ON_PREPARING');

-- CreateEnum
CREATE TYPE "Temperature" AS ENUM ('HOT', 'ICED');

-- CreateEnum
CREATE TYPE "AddOnGroupType" AS ENUM ('SINGLE', 'MULTI', 'STEPPER');

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_settings" (
    "branchId" UUID NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "currency" TEXT NOT NULL DEFAULT 'PKR',
    "deliveryRatePaisa" BIGINT NOT NULL DEFAULT 5000,
    "maxRadiusKm" DECIMAL(6,2) NOT NULL,
    "minDeliveryFeePaisa" BIGINT,
    "freeDeliveryOverPaisa" BIGINT,
    "taxBps" INTEGER NOT NULL,
    "codCapPaisa" BIGINT NOT NULL,
    "codOtpRequired" BOOLEAN NOT NULL,
    "prepTargetMinutes" INTEGER NOT NULL,
    "deductionTrigger" "DeductionTrigger" NOT NULL DEFAULT 'ON_COMPLETED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shop_settings_pkey" PRIMARY KEY ("branchId")
);

-- CreateTable
CREATE TABLE "shop_hours" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "opensAt" TIME(0) NOT NULL,
    "closesAt" TIME(0) NOT NULL,

    CONSTRAINT "shop_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_overrides" (
    "branchId" UUID NOT NULL,
    "isOpen" BOOLEAN NOT NULL,
    "until" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shop_overrides_pkey" PRIMARY KEY ("branchId")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "previousSlugs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "basePricePaisa" BIGINT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "temperature" "Temperature" NOT NULL,
    "caffeine" BOOLEAN NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "add_on_groups" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AddOnGroupType" NOT NULL,
    "min" INTEGER NOT NULL,
    "max" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "add_on_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "add_on_options" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "pricePaisa" BIGINT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "add_on_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_add_on_groups" (
    "branchId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_add_on_groups_pkey" PRIMARY KEY ("productId","groupId")
);

-- CreateIndex
CREATE UNIQUE INDEX "branches_slug_key" ON "branches"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "shop_hours_branchId_weekday_opensAt_key" ON "shop_hours"("branchId", "weekday", "opensAt");

-- CreateIndex
CREATE UNIQUE INDEX "categories_branchId_slug_key" ON "categories"("branchId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "categories_branchId_id_key" ON "categories"("branchId", "id");

-- CreateIndex
CREATE INDEX "products_branchId_categoryId_sortOrder_idx" ON "products"("branchId", "categoryId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "products_branchId_slug_key" ON "products"("branchId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "products_branchId_id_key" ON "products"("branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "add_on_groups_branchId_id_key" ON "add_on_groups"("branchId", "id");

-- CreateIndex
CREATE INDEX "add_on_options_branchId_groupId_sortOrder_idx" ON "add_on_options"("branchId", "groupId", "sortOrder");

-- CreateIndex
CREATE INDEX "product_add_on_groups_branchId_groupId_idx" ON "product_add_on_groups"("branchId", "groupId");

-- AddForeignKey
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_hours" ADD CONSTRAINT "shop_hours_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_overrides" ADD CONSTRAINT "shop_overrides_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_branchId_categoryId_fkey" FOREIGN KEY ("branchId", "categoryId") REFERENCES "categories"("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "add_on_groups" ADD CONSTRAINT "add_on_groups_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "add_on_options" ADD CONSTRAINT "add_on_options_branchId_groupId_fkey" FOREIGN KEY ("branchId", "groupId") REFERENCES "add_on_groups"("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_add_on_groups" ADD CONSTRAINT "product_add_on_groups_branchId_productId_fkey" FOREIGN KEY ("branchId", "productId") REFERENCES "products"("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_add_on_groups" ADD CONSTRAINT "product_add_on_groups_branchId_groupId_fkey" FOREIGN KEY ("branchId", "groupId") REFERENCES "add_on_groups"("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Written by hand from here on: Prisma cannot generate CHECK constraints.
ALTER TABLE "shop_settings"
  ADD CONSTRAINT "shop_settings_money_check" CHECK (
    "deliveryRatePaisa" >= 0 AND "minDeliveryFeePaisa" >= 0 AND "freeDeliveryOverPaisa" >= 0 AND "codCapPaisa" >= 0
  ),
  ADD CONSTRAINT "shop_settings_maxRadiusKm_check" CHECK ("maxRadiusKm" > 0),
  ADD CONSTRAINT "shop_settings_taxBps_check" CHECK ("taxBps" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "shop_settings_prepTargetMinutes_check" CHECK ("prepTargetMinutes" > 0);

ALTER TABLE "shop_hours" ADD CONSTRAINT "shop_hours_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7);

ALTER TABLE "products" ADD CONSTRAINT "products_basePricePaisa_check" CHECK ("basePricePaisa" >= 0);

-- The same rules as addOnGroupSchema in @sc/shared.
ALTER TABLE "add_on_groups"
  ADD CONSTRAINT "add_on_groups_min_max_check" CHECK ("min" >= 0 AND "max" >= 1 AND "min" <= "max"),
  ADD CONSTRAINT "add_on_groups_type_max_check" CHECK ("type" = 'MULTI' OR "max" = 1);

ALTER TABLE "add_on_options" ADD CONSTRAINT "add_on_options_pricePaisa_check" CHECK ("pricePaisa" >= 0);
