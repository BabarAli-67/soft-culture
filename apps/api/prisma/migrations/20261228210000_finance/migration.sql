--  · The money side: the daily cash count, importing a payment company's
-- own file, bills that come round again, and the reminders about them.
-- Expand only: new tables, and new nullable columns on expenses.

CREATE TYPE "ExpenseEvery" AS ENUM ('WEEK', 'MONTH');
CREATE TYPE "ReminderKind" AS ENUM ('DUE_SOON', 'OVERDUE');
CREATE TYPE "CashUpState" AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE "ReconciliationOutcome" AS ENUM ('MATCHED', 'UNMATCHED', 'DISAGREES');

/* ------------------------------------------------- bills that come round again */

CREATE TABLE "expense_rules" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "vendor" TEXT,
    "every" "ExpenseEvery" NOT NULL,
    "dayOf" SMALLINT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_rules_pkey" PRIMARY KEY ("id")
);

-- A monthly bill on the 30th would skip February. 1 to 28 always exists.
ALTER TABLE "expense_rules" ADD CONSTRAINT "expense_rules_day_exists"
  CHECK (("every" = 'MONTH' AND "dayOf" BETWEEN 1 AND 28) OR ("every" = 'WEEK' AND "dayOf" BETWEEN 1 AND 7));
ALTER TABLE "expense_rules" ADD CONSTRAINT "expense_rules_amount_positive" CHECK ("amountPaisa" > 0);
ALTER TABLE "expense_rules" ADD CONSTRAINT "expense_rules_in_order" CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn");
CREATE INDEX "expense_rules_branchId_isActive_idx" ON "expense_rules"("branchId", "isActive");
ALTER TABLE "expense_rules" ADD CONSTRAINT "expense_rules_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

/* --------------------------------------------------------- expenses grow a few */

ALTER TABLE "expenses"
  ADD COLUMN "dueOn" DATE,
  ADD COLUMN "paidOn" DATE,
  ADD COLUMN "receiptUrl" TEXT,
  ADD COLUMN "ruleId" UUID,
  ADD COLUMN "periodOn" DATE;

-- This is what makes the job safe to run five times: the second insert for a
-- period loses to this index rather than writing a second bill.
CREATE UNIQUE INDEX "expenses_ruleId_periodOn_key" ON "expenses"("ruleId", "periodOn");
CREATE INDEX "expenses_branchId_status_dueOn_idx" ON "expenses"("branchId", "status", "dueOn");
CREATE INDEX "expenses_ruleId_idx" ON "expenses"("ruleId");
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_ruleId_fkey"
  FOREIGN KEY ("ruleId") REFERENCES "expense_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- A bill made by a rule always says which period it is for, and one entered by
-- hand never does: the unique index above only means anything if that holds.
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_period_with_rule"
  CHECK (("ruleId" IS NULL AND "periodOn" IS NULL) OR ("ruleId" IS NOT NULL AND "periodOn" IS NOT NULL));
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_has_a_day"
  CHECK ("status" <> 'PAID' OR "paidOn" IS NOT NULL);

/* ------------------------------------------------------------------ reminders */

CREATE TABLE "reminders" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "expenseId" UUID NOT NULL,
    "onDay" DATE NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reminders_expenseId_kind_onDay_key" ON "reminders"("expenseId", "kind", "onDay");
CREATE INDEX "reminders_branchId_readAt_idx" ON "reminders"("branchId", "readAt");
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_expenseId_fkey"
  FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

/* ------------------------------------------------------------ the cash count */

CREATE TABLE "cash_ups" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "onDay" DATE NOT NULL,
    "state" "CashUpState" NOT NULL DEFAULT 'OPEN',
    "expectedPaisa" BIGINT NOT NULL,
    "countedPaisa" BIGINT,
    "differencePaisa" BIGINT,
    "reason" TEXT,
    "countedById" UUID,
    "countedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cash_ups_pkey" PRIMARY KEY ("id")
);

-- One count a day, so closing it twice cannot make two records disagree.
CREATE UNIQUE INDEX "cash_ups_branchId_onDay_key" ON "cash_ups"("branchId", "onDay");
CREATE INDEX "cash_ups_countedById_idx" ON "cash_ups"("countedById");
-- A difference always has a reason typed against it. This is the card's own rule,
-- kept by the database as well as by the API.
ALTER TABLE "cash_ups" ADD CONSTRAINT "cash_ups_difference_has_a_reason"
  CHECK ("state" = 'OPEN' OR "differencePaisa" = 0 OR (length(btrim(coalesce("reason", ''))) > 0));
ALTER TABLE "cash_ups" ADD CONSTRAINT "cash_ups_closed_was_counted"
  CHECK ("state" = 'OPEN' OR ("countedPaisa" IS NOT NULL AND "differencePaisa" IS NOT NULL AND "countedAt" IS NOT NULL));
ALTER TABLE "cash_ups" ADD CONSTRAINT "cash_ups_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_ups" ADD CONSTRAINT "cash_ups_countedById_fkey"
  FOREIGN KEY ("countedById") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

/* ------------------------------------------- the payment company's own file */

CREATE TABLE "reconciliations" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "provider" "PaymentMethod" NOT NULL,
    "filename" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "matched" INTEGER NOT NULL,
    "unmatched" INTEGER NOT NULL,
    "disagreeing" INTEGER NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliations_pkey" PRIMARY KEY ("id")
);

-- The same file twice is refused rather than counted twice.
CREATE UNIQUE INDEX "reconciliations_branchId_fileHash_key" ON "reconciliations"("branchId", "fileHash");
CREATE INDEX "reconciliations_branchId_createdAt_idx" ON "reconciliations"("branchId", "createdAt");
CREATE INDEX "reconciliations_uploadedById_idx" ON "reconciliations"("uploadedById");
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_uploadedById_fkey"
  FOREIGN KEY ("uploadedById") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "reconciliation_rows" (
    "id" UUID NOT NULL,
    "reconciliationId" UUID NOT NULL,
    "providerTxnId" TEXT NOT NULL,
    "amountPaisa" BIGINT NOT NULL,
    "providerStatus" TEXT NOT NULL,
    "settledOn" DATE,
    "outcome" "ReconciliationOutcome" NOT NULL,
    "paymentId" UUID,
    "note" TEXT,

    CONSTRAINT "reconciliation_rows_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "reconciliation_rows_reconciliationId_outcome_idx" ON "reconciliation_rows"("reconciliationId", "outcome");
CREATE INDEX "reconciliation_rows_paymentId_idx" ON "reconciliation_rows"("paymentId");
-- A row that found its payment names it; one that did not cannot.
ALTER TABLE "reconciliation_rows" ADD CONSTRAINT "reconciliation_rows_matched_has_a_payment"
  CHECK (("outcome" = 'UNMATCHED' AND "paymentId" IS NULL) OR ("outcome" <> 'UNMATCHED' AND "paymentId" IS NOT NULL));
ALTER TABLE "reconciliation_rows" ADD CONSTRAINT "reconciliation_rows_reconciliationId_fkey"
  FOREIGN KEY ("reconciliationId") REFERENCES "reconciliations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reconciliation_rows" ADD CONSTRAINT "reconciliation_rows_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
