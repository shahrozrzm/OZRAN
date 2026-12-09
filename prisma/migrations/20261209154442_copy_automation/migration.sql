-- CreateEnum
CREATE TYPE "CopyExecutionStatus" AS ENUM ('PENDING', 'SKIPPED', 'SENT', 'CONFIRMED', 'FAILED');

-- CreateTable
CREATE TABLE "CopyAutomation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "network" "Network" NOT NULL,
    "ownerWallet" TEXT NOT NULL,
    "swigAddress" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "executor" TEXT NOT NULL,
    "dailyCapLamports" BIGINT NOT NULL,
    "maxTradeLamports" BIGINT NOT NULL,
    "maxImpactBps" INTEGER NOT NULL DEFAULT 300,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastError" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CopyAutomation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CopyExecution" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "leader" TEXT NOT NULL,
    "signalSignature" TEXT NOT NULL,
    "mint" TEXT NOT NULL,
    "lamports" BIGINT NOT NULL DEFAULT 0,
    "status" "CopyExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "reason" VARCHAR(300),
    "signature" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CopyExecution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CopyAutomation_enabled_network_idx" ON "CopyAutomation"("enabled", "network");

-- CreateIndex
CREATE UNIQUE INDEX "CopyAutomation_userId_network_key" ON "CopyAutomation"("userId", "network");

-- CreateIndex
CREATE UNIQUE INDEX "CopyAutomation_swigAddress_network_key" ON "CopyAutomation"("swigAddress", "network");

-- CreateIndex
CREATE INDEX "CopyExecution_automationId_createdAt_idx" ON "CopyExecution"("automationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CopyExecution_automationId_signalSignature_key" ON "CopyExecution"("automationId", "signalSignature");

-- AddForeignKey
ALTER TABLE "CopyAutomation" ADD CONSTRAINT "CopyAutomation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CopyExecution" ADD CONSTRAINT "CopyExecution_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "CopyAutomation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
