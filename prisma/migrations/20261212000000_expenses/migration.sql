-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "incurredAt" TIMESTAMP(3) NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "reference" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Expense_incurredAt_idx" ON "Expense"("incurredAt");


-- Expenses are voided, never deleted.
CREATE OR REPLACE FUNCTION expense_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Expense rows cannot be deleted; void them instead' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER expense_no_delete BEFORE DELETE ON "Expense" FOR EACH ROW EXECUTE FUNCTION expense_no_delete();
