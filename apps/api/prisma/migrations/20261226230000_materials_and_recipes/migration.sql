-- Raw materials and recipes, plus a version column on everything the
-- catalogue screens edit, so two people cannot overwrite each other.
-- Expand only: nothing is dropped and nothing existing is rewritten.

CREATE TYPE "BaseUnit" AS ENUM ('G', 'ML', 'PCS');

ALTER TABLE "categories" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "add_on_groups" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- A recipe line points at an option within one branch, so the pair must be unique.
CREATE UNIQUE INDEX "add_on_options_branchId_id_key" ON "add_on_options" ("branchId", "id");

CREATE TABLE "raw_materials" (
  "id"               UUID         NOT NULL,
  "branchId"         UUID         NOT NULL,
  "name"             TEXT         NOT NULL,
  "unit"             "BaseUnit"   NOT NULL,
  "costPerUnitPaisa" BIGINT       NOT NULL,
  "lowStockAt"       DECIMAL(12,3) NOT NULL,
  "supplier"         TEXT,
  "isArchived"       BOOLEAN      NOT NULL DEFAULT false,
  "version"          INTEGER      NOT NULL DEFAULT 1,
  "createdAt"        TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "raw_materials_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "raw_materials_branch_fkey" FOREIGN KEY ("branchId") REFERENCES "branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- Money is never negative, the warning level is never negative, and a name is never blank.
  CONSTRAINT "raw_materials_cost_check" CHECK ("costPerUnitPaisa" >= 0),
  CONSTRAINT "raw_materials_low_stock_check" CHECK ("lowStockAt" >= 0),
  CONSTRAINT "raw_materials_name_check" CHECK (length(btrim("name")) > 0),
  -- Pieces are counted whole, wherever the amount is written.
  CONSTRAINT "raw_materials_whole_pieces_check" CHECK ("unit" <> 'PCS' OR "lowStockAt" = trunc("lowStockAt"))
);

CREATE UNIQUE INDEX "raw_materials_branchId_id_key" ON "raw_materials" ("branchId", "id");
CREATE UNIQUE INDEX "raw_materials_branchId_name_key" ON "raw_materials" ("branchId", "name");

CREATE TABLE "recipe_items" (
  "branchId"   UUID          NOT NULL,
  "productId"  UUID          NOT NULL,
  "materialId" UUID          NOT NULL,
  "amount"     DECIMAL(12,3) NOT NULL,

  CONSTRAINT "recipe_items_pkey" PRIMARY KEY ("productId", "materialId"),
  CONSTRAINT "recipe_items_product_fkey" FOREIGN KEY ("branchId", "productId") REFERENCES "products" ("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recipe_items_material_fkey" FOREIGN KEY ("branchId", "materialId") REFERENCES "raw_materials" ("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- A drink uses an amount of something; nothing is used by writing zero.
  CONSTRAINT "recipe_items_amount_check" CHECK ("amount" > 0)
);

CREATE INDEX "recipe_items_branchId_materialId_idx" ON "recipe_items" ("branchId", "materialId");

CREATE TABLE "add_on_recipe_deltas" (
  "branchId"   UUID          NOT NULL,
  "optionId"   UUID          NOT NULL,
  "materialId" UUID          NOT NULL,
  "amount"     DECIMAL(12,3) NOT NULL,

  CONSTRAINT "add_on_recipe_deltas_pkey" PRIMARY KEY ("optionId", "materialId"),
  CONSTRAINT "add_on_recipe_deltas_option_fkey" FOREIGN KEY ("branchId", "optionId") REFERENCES "add_on_options" ("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "add_on_recipe_deltas_material_fkey" FOREIGN KEY ("branchId", "materialId") REFERENCES "raw_materials" ("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- An add-on either puts something in or takes it out. Zero means nothing at all.
  CONSTRAINT "add_on_recipe_deltas_amount_check" CHECK ("amount" <> 0)
);

CREATE INDEX "add_on_recipe_deltas_branchId_materialId_idx" ON "add_on_recipe_deltas" ("branchId", "materialId");
