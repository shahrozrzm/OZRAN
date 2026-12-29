-- CreateTable
CREATE TABLE "CopyBlock" (
    "id" TEXT NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "value" VARCHAR(64) NOT NULL,
    "network" VARCHAR(8),
    "reason" VARCHAR(200) NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CopyBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CopyBlock_kind_value_key" ON "CopyBlock"("kind", "value");
