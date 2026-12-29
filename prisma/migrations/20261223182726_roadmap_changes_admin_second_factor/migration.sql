-- CreateTable
CREATE TABLE "RoadmapChange" (
    "id" TEXT NOT NULL,
    "itemKey" VARCHAR(40) NOT NULL,
    "fromStatus" VARCHAR(16) NOT NULL,
    "toStatus" VARCHAR(16) NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "evidenceUrl" VARCHAR(300),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoadmapChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSecondFactor" (
    "userId" TEXT NOT NULL,
    "secret" VARCHAR(200) NOT NULL,
    "recovery" TEXT[],
    "lastStep" INTEGER NOT NULL DEFAULT 0,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminSecondFactor_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AdminSecondFactorPass" (
    "sessionId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminSecondFactorPass_pkey" PRIMARY KEY ("sessionId")
);

-- CreateIndex
CREATE INDEX "RoadmapChange_createdAt_idx" ON "RoadmapChange"("createdAt");

-- AddForeignKey
ALTER TABLE "AdminSecondFactor" ADD CONSTRAINT "AdminSecondFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminSecondFactorPass" ADD CONSTRAINT "AdminSecondFactorPass_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
