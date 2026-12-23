-- CreateIndex
CREATE INDEX "Claim_userId_idx" ON "Claim"("userId");

-- CreateIndex
CREATE INDEX "Contribution_userId_idx" ON "Contribution"("userId");

-- CreateIndex
CREATE INDEX "LaunchParticipant_userId_idx" ON "LaunchParticipant"("userId");

-- CreateIndex
CREATE INDEX "LiquidityPool_projectId_idx" ON "LiquidityPool"("projectId");

-- CreateIndex
CREATE INDEX "Project_tokenId_idx" ON "Project"("tokenId");

-- CreateIndex
CREATE INDEX "User_adminRoleId_idx" ON "User"("adminRoleId");

-- CreateIndex
CREATE INDEX "VaultApproval_userId_idx" ON "VaultApproval"("userId");

-- CreateIndex
CREATE INDEX "VaultMember_userId_idx" ON "VaultMember"("userId");

-- CreateIndex
CREATE INDEX "VaultTransaction_proposerId_idx" ON "VaultTransaction"("proposerId");

