-- CreateEnum
CREATE TYPE "CurvePhase" AS ENUM ('ACTIVE', 'THRESHOLD_REACHED', 'MIGRATION_PENDING', 'MIGRATED', 'MIGRATION_FAILED', 'MANUAL_INTERVENTION');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "disclosures" JSONB;

-- CreateTable
CREATE TABLE "BondingCurve" (
    "id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "network" "Network" NOT NULL,
    "mint" TEXT NOT NULL,
    "creator" TEXT NOT NULL,
    "platformTreasury" TEXT NOT NULL,
    "projectId" TEXT,
    "tokenName" TEXT,
    "tokenSymbol" TEXT,
    "imageUrl" TEXT,
    "decimals" INTEGER NOT NULL DEFAULT 6,
    "phase" "CurvePhase" NOT NULL DEFAULT 'ACTIVE',
    "virtualSol" DECIMAL(40,0) NOT NULL,
    "virtualToken" DECIMAL(40,0) NOT NULL,
    "vs" DECIMAL(40,0) NOT NULL,
    "vt" DECIMAL(40,0) NOT NULL,
    "realSol" DECIMAL(40,0) NOT NULL,
    "realToken" DECIMAL(40,0) NOT NULL,
    "curveSupply" DECIMAL(40,0) NOT NULL,
    "migrationTokens" DECIMAL(40,0) NOT NULL,
    "graduationSol" DECIMAL(40,0) NOT NULL,
    "migrationReserve" DECIMAL(40,0) NOT NULL,
    "platformFeeBps" INTEGER NOT NULL,
    "creatorFeeBps" INTEGER NOT NULL,
    "protection" JSONB NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "protectionEndAt" TIMESTAMP(3) NOT NULL,
    "lpMode" TEXT NOT NULL,
    "lpLockSeconds" INTEGER NOT NULL DEFAULT 0,
    "buys" INTEGER NOT NULL DEFAULT 0,
    "sells" INTEGER NOT NULL DEFAULT 0,
    "volumeSol" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "createdAtChain" TIMESTAMP(3) NOT NULL,
    "graduatedAt" TIMESTAMP(3),
    "migratedAt" TIMESTAMP(3),
    "pool" TEXT,
    "lpMint" TEXT,
    "lpAmount" DECIMAL(40,0),
    "lpUnlockAt" TIMESTAMP(3),
    "lpWithdrawn" BOOLEAN NOT NULL DEFAULT false,
    "poolSol" DECIMAL(40,0),
    "poolTokens" DECIMAL(40,0),
    "burnedTokens" DECIMAL(40,0),
    "migrationAttempts" INTEGER NOT NULL DEFAULT 0,
    "nextMigrationAt" TIMESTAMP(3),
    "lastMigrationError" VARCHAR(500),
    "lastSignature" TEXT,
    "indexedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BondingCurve_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurveTrade" (
    "id" TEXT NOT NULL,
    "curveId" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "eventIndex" INTEGER NOT NULL,
    "slot" BIGINT,
    "trader" TEXT NOT NULL,
    "isBuy" BOOLEAN NOT NULL,
    "solAmount" DECIMAL(40,0) NOT NULL,
    "tokenAmount" DECIMAL(40,0) NOT NULL,
    "platformFee" DECIMAL(40,0) NOT NULL,
    "creatorFee" DECIMAL(40,0) NOT NULL,
    "vs" DECIMAL(40,0) NOT NULL,
    "vt" DECIMAL(40,0) NOT NULL,
    "realSol" DECIMAL(40,0) NOT NULL,
    "realToken" DECIMAL(40,0) NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CurveTrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurveMigration" (
    "id" TEXT NOT NULL,
    "curveId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "signature" TEXT,
    "error" VARCHAR(500),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "CurveMigration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TokenLockRecord" (
    "id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "network" "Network" NOT NULL,
    "mint" TEXT NOT NULL,
    "funder" TEXT NOT NULL,
    "beneficiary" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "total" DECIMAL(40,0) NOT NULL,
    "claimed" DECIMAL(40,0) NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "cliffAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "tranches" JSONB,
    "indexedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TokenLockRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectReview" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromStatus" "ProjectStatus" NOT NULL,
    "toStatus" "ProjectStatus" NOT NULL,
    "note" VARCHAR(2000),
    "checklist" JSONB,
    "reviewerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsoredPlacement" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "network" "Network" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SponsoredPlacement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BondingCurve_network_phase_idx" ON "BondingCurve"("network", "phase");

-- CreateIndex
CREATE INDEX "BondingCurve_creator_idx" ON "BondingCurve"("creator");

-- CreateIndex
CREATE INDEX "BondingCurve_projectId_idx" ON "BondingCurve"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "BondingCurve_address_network_key" ON "BondingCurve"("address", "network");

-- CreateIndex
CREATE UNIQUE INDEX "BondingCurve_mint_network_key" ON "BondingCurve"("mint", "network");

-- CreateIndex
CREATE INDEX "CurveTrade_curveId_ts_idx" ON "CurveTrade"("curveId", "ts");

-- CreateIndex
CREATE INDEX "CurveTrade_trader_idx" ON "CurveTrade"("trader");

-- CreateIndex
CREATE UNIQUE INDEX "CurveTrade_signature_eventIndex_key" ON "CurveTrade"("signature", "eventIndex");

-- CreateIndex
CREATE INDEX "CurveMigration_curveId_startedAt_idx" ON "CurveMigration"("curveId", "startedAt");

-- CreateIndex
CREATE INDEX "TokenLockRecord_mint_network_idx" ON "TokenLockRecord"("mint", "network");

-- CreateIndex
CREATE INDEX "TokenLockRecord_funder_idx" ON "TokenLockRecord"("funder");

-- CreateIndex
CREATE INDEX "TokenLockRecord_beneficiary_idx" ON "TokenLockRecord"("beneficiary");

-- CreateIndex
CREATE UNIQUE INDEX "TokenLockRecord_address_network_key" ON "TokenLockRecord"("address", "network");

-- CreateIndex
CREATE INDEX "ProjectReview_projectId_createdAt_idx" ON "ProjectReview"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "SponsoredPlacement_network_endsAt_idx" ON "SponsoredPlacement"("network", "endsAt");

-- AddForeignKey
ALTER TABLE "BondingCurve" ADD CONSTRAINT "BondingCurve_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurveTrade" ADD CONSTRAINT "CurveTrade_curveId_fkey" FOREIGN KEY ("curveId") REFERENCES "BondingCurve"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurveMigration" ADD CONSTRAINT "CurveMigration_curveId_fkey" FOREIGN KEY ("curveId") REFERENCES "BondingCurve"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReview" ADD CONSTRAINT "ProjectReview_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
