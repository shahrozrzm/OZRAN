-- CreateTable
CREATE TABLE "CopyFollow" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "label" VARCHAR(48) NOT NULL,
    "network" VARCHAR(8) NOT NULL DEFAULT 'mainnet',
    "sizing" VARCHAR(8) NOT NULL DEFAULT 'fixed',
    "fixedLamports" BIGINT NOT NULL DEFAULT 100000000,
    "ratioBps" INTEGER NOT NULL DEFAULT 1000,
    "maxLamports" BIGINT NOT NULL DEFAULT 1000000000,
    "slippageBps" INTEGER NOT NULL DEFAULT 100,
    "copySells" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CopyFollow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CopyFollow_userId_idx" ON "CopyFollow"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CopyFollow_userId_address_network_key" ON "CopyFollow"("userId", "address", "network");

-- AddForeignKey
ALTER TABLE "CopyFollow" ADD CONSTRAINT "CopyFollow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
