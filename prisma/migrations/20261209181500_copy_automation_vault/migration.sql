-- CreateEnum
CREATE TYPE "CopyAutomationKind" AS ENUM ('SWIG', 'VAULT');

-- DropIndex
DROP INDEX "CopyAutomation_userId_network_key";

-- AlterTable
ALTER TABLE "CopyAutomation" ADD COLUMN     "kind" "CopyAutomationKind" NOT NULL DEFAULT 'SWIG';

-- AlterTable
ALTER TABLE "CopyExecution" ADD COLUMN     "side" VARCHAR(4) NOT NULL DEFAULT 'buy';

-- CreateIndex
CREATE UNIQUE INDEX "CopyAutomation_userId_network_kind_key" ON "CopyAutomation"("userId", "network", "kind");

