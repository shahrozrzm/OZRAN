-- CreateTable
CREATE TABLE "GovProposal" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "options" TEXT[],
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GovProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GovVote" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "option" INTEGER NOT NULL,
    "message" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GovVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GovProposal_endsAt_idx" ON "GovProposal"("endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "GovVote_proposalId_userId_key" ON "GovVote"("proposalId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "GovVote_proposalId_wallet_key" ON "GovVote"("proposalId", "wallet");

-- AddForeignKey
ALTER TABLE "GovVote" ADD CONSTRAINT "GovVote_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "GovProposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

