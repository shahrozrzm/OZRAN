-- AlterTable
ALTER TABLE "TokenCreation" ADD COLUMN     "feeAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "termsVersion" TEXT;

-- CreateTable
CREATE TABLE "FeeReceipt" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "feeKey" TEXT NOT NULL,
    "network" "Network" NOT NULL,
    "userId" TEXT,
    "payerWallet" TEXT NOT NULL,
    "treasury" TEXT NOT NULL,
    "lamports" BIGINT NOT NULL,
    "signature" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "mint" TEXT,
    "creationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeeReceipt_number_key" ON "FeeReceipt"("number");

-- CreateIndex
CREATE UNIQUE INDEX "FeeReceipt_creationId_key" ON "FeeReceipt"("creationId");

-- CreateIndex
CREATE INDEX "FeeReceipt_network_paidAt_idx" ON "FeeReceipt"("network", "paidAt");

-- CreateIndex
CREATE INDEX "FeeReceipt_userId_paidAt_idx" ON "FeeReceipt"("userId", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "FeeReceipt_signature_network_feeKey_key" ON "FeeReceipt"("signature", "network", "feeKey");

-- AddForeignKey
ALTER TABLE "FeeReceipt" ADD CONSTRAINT "FeeReceipt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeReceipt" ADD CONSTRAINT "FeeReceipt_creationId_fkey" FOREIGN KEY ("creationId") REFERENCES "TokenCreation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: creations that were already confirmed on-chain with a verified platform fee before this ledger existed.
-- paidAt uses the confirmation time recorded then (block time was not stored at the time).
INSERT INTO "FeeReceipt" ("id", "feeKey", "network", "userId", "payerWallet", "treasury", "lamports", "signature", "paidAt", "description", "mint", "creationId")
SELECT 'bf_' || c."id", 'token_creation', c."network", c."userId", c."wallet", c."feeTreasury", c."feeLamports", c."signature", c."updatedAt",
       'Token creation service: ' || m."symbol" || ' (' || c."mint" || ')', c."mint", c."id"
FROM "TokenCreation" c JOIN "TokenMetadata" m ON m."id" = c."metadataId"
WHERE c."status" = 'CONFIRMED' AND c."feeLamports" > 0 AND c."feeTreasury" IS NOT NULL AND c."signature" IS NOT NULL
ORDER BY c."updatedAt"
ON CONFLICT DO NOTHING;
