--  · The stock ledger, the deduction queue, low-stock alerts and expense drafts.
-- Expand only: everything here is new, or a new column with a default, so a server
-- running the previous build keeps working while this is applied.

CREATE TYPE "StockMove" AS ENUM ('SALE', 'SALE_REVERSAL', 'RESTOCK', 'WASTAGE', 'ADJUSTMENT');
CREATE TYPE "StockTaskKind" AS ENUM ('DEDUCT', 'REVERSE');
CREATE TYPE "ExpenseCategory" AS ENUM ('RENT', 'INVENTORY', 'UTILITIES', 'SALARIES', 'OTHER');
CREATE TYPE "ExpenseStatus" AS ENUM ('DRAFT', 'DUE', 'PAID', 'OVERDUE');

-- How much is in the store room. May go below zero: the kitchen is never blocked.
ALTER TABLE "raw_materials" ADD COLUMN "onHand" DECIMAL(14,3) NOT NULL DEFAULT 0;

-- Kept back on top of one serving before a drink calls itself sold out.
ALTER TABLE "shop_settings" ADD COLUMN "stockReservePercent" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_reserve_sane" CHECK ("stockReservePercent" BETWEEN 0 AND 100);

-- The rule in force when the order was placed. Null on orders placed before this.
ALTER TABLE "orders" ADD COLUMN "deductionTrigger" "DeductionTrigger";

CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "move" "StockMove" NOT NULL,
    "amount" DECIMAL(12,3) NOT NULL,
    "unitCostPaisa" BIGINT NOT NULL,
    "onHandAfter" DECIMAL(14,3) NOT NULL,
    "orderItemId" UUID,
    "actorId" UUID,
    "note" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- A row that moves nothing is noise in a ledger.
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_amount_not_zero" CHECK ("amount" <> 0);
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_cost_not_negative" CHECK ("unitCostPaisa" >= 0);
-- Stock arriving is a plus; waste is a minus. A correction may be either.
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_direction" CHECK (
  ("move" = 'RESTOCK' AND "amount" > 0) OR
  ("move" = 'WASTAGE' AND "amount" < 0) OR
  "move" IN ('SALE', 'SALE_REVERSAL', 'ADJUSTMENT')
);
-- A sale always names the order line it came from; a restock never does.
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_sale_has_line" CHECK (
  ("move" IN ('SALE', 'SALE_REVERSAL')) = ("orderItemId" IS NOT NULL)
);

-- The promise that one order line takes a material off once and puts it back once,
-- however many times the job runs or however many servers run it (AC-4.6-2).
CREATE UNIQUE INDEX "stock_movements_orderItemId_materialId_move_key"
  ON "stock_movements"("orderItemId", "materialId", "move");
CREATE INDEX "stock_movements_branchId_at_idx" ON "stock_movements"("branchId", "at");
CREATE INDEX "stock_movements_branchId_materialId_at_idx" ON "stock_movements"("branchId", "materialId", "at");
CREATE INDEX "stock_movements_actorId_idx" ON "stock_movements"("actorId");

ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branchId_materialId_fkey"
  FOREIGN KEY ("branchId", "materialId") REFERENCES "raw_materials"("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_orderItemId_fkey"
  FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "stock_alerts" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "onHand" DECIMAL(14,3) NOT NULL,
    "lowStockAt" DECIMAL(12,3) NOT NULL,
    "raisedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clearedAt" TIMESTAMPTZ(3),

    CONSTRAINT "stock_alerts_pkey" PRIMARY KEY ("id")
);

-- At most one open warning per material, enforced by the database rather than by
-- hoping two orders never cross the level at the same moment (AC-4.6-4).
CREATE UNIQUE INDEX "stock_alerts_one_open_per_material"
  ON "stock_alerts"("materialId") WHERE "clearedAt" IS NULL;
CREATE INDEX "stock_alerts_branchId_clearedAt_idx" ON "stock_alerts"("branchId", "clearedAt");
CREATE INDEX "stock_alerts_materialId_clearedAt_idx" ON "stock_alerts"("materialId", "clearedAt");

ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_branchId_materialId_fkey"
  FOREIGN KEY ("branchId", "materialId") REFERENCES "raw_materials"("branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "stock_tasks" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "kind" "StockTaskKind" NOT NULL,
    "runAfter" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "doneAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_tasks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stock_tasks_orderId_kind_key" ON "stock_tasks"("orderId", "kind");
CREATE INDEX "stock_tasks_doneAt_runAfter_idx" ON "stock_tasks"("doneAt", "runAfter");
CREATE INDEX "stock_tasks_branchId_idx" ON "stock_tasks"("branchId");

ALTER TABLE "stock_tasks" ADD CONSTRAINT "stock_tasks_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_tasks" ADD CONSTRAINT "stock_tasks_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'DRAFT',
    "amountPaisa" BIGINT NOT NULL,
    "vendor" TEXT,
    "note" TEXT,
    "incurredOn" DATE NOT NULL,
    "movementId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_not_negative" CHECK ("amountPaisa" >= 0);
CREATE UNIQUE INDEX "expenses_movementId_key" ON "expenses"("movementId");
CREATE INDEX "expenses_branchId_incurredOn_idx" ON "expenses"("branchId", "incurredOn");
CREATE INDEX "expenses_createdById_idx" ON "expenses"("createdById");

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
