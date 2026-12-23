-- CreateTable
CREATE TABLE "Announcement" (
    "id" TEXT NOT NULL,
    "topic" VARCHAR(16) NOT NULL,
    "category" VARCHAR(16) NOT NULL,
    "stage" VARCHAR(16),
    "title" VARCHAR(140) NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "sourceUrl" VARCHAR(300),
    "state" VARCHAR(16) NOT NULL DEFAULT 'draft',
    "publishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Announcement_state_topic_publishedAt_idx" ON "Announcement"("state", "topic", "publishedAt");
