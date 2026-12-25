-- Commercial fixes (docs/COMMERCIAL_READINESS_AUDIT.md: CR-07, CR-11, CR-12, CR-13, CR-23). Only adds: no row is changed
-- except that existing Mainnet receipts get their number. The previous version of the app runs on it unchanged.
--
-- Rollback, if ever needed (loses only what these additions hold):
--   DROP TRIGGER "FeeReceipt_number" ON "FeeReceipt"; DROP FUNCTION fee_receipt_number();
--   ALTER TABLE "SupportTicket" DROP COLUMN "receiptId";
--   ALTER TABLE "TokenMetadata" DROP COLUMN "removedAt", DROP COLUMN "removedContent";
--   DROP TABLE "FeeRefund", "RemovedUpload", "ContentReport";
--   ALTER TABLE "FeeReceipt" DROP COLUMN "mainnetNumber", DROP COLUMN "solUsd", DROP COLUMN "usdValue", DROP COLUMN "termsVersion";
--   DROP INDEX "FeeReceipt_payerWallet_idx";
-- Before dropping "TokenMetadata"."removedContent", undo open removals or copy them: it holds the removed texts.

-- AlterTable
ALTER TABLE "FeeReceipt" ADD COLUMN     "mainnetNumber" INTEGER,
ADD COLUMN     "solUsd" DECIMAL(24,6),
ADD COLUMN     "termsVersion" TEXT,
ADD COLUMN     "usdValue" DECIMAL(24,6);

-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN     "receiptId" TEXT;

-- AlterTable
ALTER TABLE "TokenMetadata" ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "removedContent" JSONB;

-- CreateTable
CREATE TABLE "FeeRefund" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "ticketId" TEXT,
    "signature" TEXT NOT NULL,
    "fromWallet" TEXT NOT NULL,
    "toWallet" TEXT NOT NULL,
    "lamports" BIGINT NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "refundedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemovedUpload" (
    "name" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "data" BYTEA,
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemovedUpload_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "ContentReport" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "network" "Network",
    "reason" TEXT NOT NULL,
    "details" VARCHAR(1000),
    "reporterId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "decision" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeeRefund_signature_key" ON "FeeRefund"("signature");

-- CreateIndex
CREATE INDEX "FeeRefund_receiptId_idx" ON "FeeRefund"("receiptId");

-- CreateIndex
CREATE INDEX "FeeRefund_ticketId_idx" ON "FeeRefund"("ticketId");

-- CreateIndex
CREATE INDEX "RemovedUpload_removedAt_idx" ON "RemovedUpload"("removedAt");

-- CreateIndex
CREATE INDEX "ContentReport_status_createdAt_idx" ON "ContentReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ContentReport_targetType_targetId_idx" ON "ContentReport"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "ContentReport_reporterId_idx" ON "ContentReport"("reporterId");

-- CreateIndex
CREATE UNIQUE INDEX "FeeReceipt_mainnetNumber_key" ON "FeeReceipt"("mainnetNumber");

-- CreateIndex
CREATE INDEX "FeeReceipt_payerWallet_idx" ON "FeeReceipt"("payerWallet");

-- CreateIndex
CREATE INDEX "SupportTicket_receiptId_idx" ON "SupportTicket"("receiptId");

-- CreateIndex
CREATE INDEX "TokenMetadata_removedAt_idx" ON "TokenMetadata"("removedAt");

-- AddForeignKey
ALTER TABLE "FeeRefund" ADD CONSTRAINT "FeeRefund_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "FeeReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeRefund" ADD CONSTRAINT "FeeRefund_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentReport" ADD CONSTRAINT "ContentReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "FeeReceipt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The real receipts' own series, 1, 2, 3, ... without gaps. A sequence would leave a gap for every insert that is rolled
-- back or finds the receipt already there, so the next number is read under a lock that lasts until the transaction ends.
-- The number is always set here and can never be changed; code cannot choose it.
UPDATE "FeeReceipt" r SET "mainnetNumber" = n."k"
FROM (SELECT "id", row_number() OVER (ORDER BY "number") AS "k" FROM "FeeReceipt" WHERE "network" = 'mainnet') n
WHERE r."id" = n."id";

CREATE FUNCTION fee_receipt_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."mainnetNumber" IS DISTINCT FROM OLD."mainnetNumber" OR NEW."network" IS DISTINCT FROM OLD."network" THEN
      RAISE EXCEPTION 'The number of a receipt cannot be changed';
    END IF;
    RETURN NEW;
  END IF;
  NEW."mainnetNumber" := NULL;
  IF NEW."network" = 'mainnet' THEN
    PERFORM pg_advisory_xact_lock(hashtext('fee_receipt_number'));
    SELECT coalesce(max("mainnetNumber"), 0) + 1 INTO NEW."mainnetNumber" FROM "FeeReceipt";
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "FeeReceipt_number" BEFORE INSERT OR UPDATE OF "mainnetNumber", "network" ON "FeeReceipt"
  FOR EACH ROW EXECUTE FUNCTION fee_receipt_number();
