-- AlterTable
ALTER TABLE "CopyAutomation" ADD COLUMN     "exitsCheckedAt" TIMESTAMP(3),
ADD COLUMN     "stopLossBps" INTEGER,
ADD COLUMN     "takeProfitBps" INTEGER;

-- CreateTable
CREATE TABLE "CopyAlert" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "mint" TEXT NOT NULL,
    "kind" VARCHAR(2) NOT NULL,
    "openedTs" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CopyAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CopyAlert_automationId_mint_kind_openedTs_key" ON "CopyAlert"("automationId", "mint", "kind", "openedTs");

-- AddForeignKey
ALTER TABLE "CopyAlert" ADD CONSTRAINT "CopyAlert_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "CopyAutomation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
