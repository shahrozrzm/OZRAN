export type ProjectStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "SUSPENDED";
export type LaunchView = {
  id: string; model: string; status: string; acceptedMint: string;
  hardCap: string; softCap: string | null; minContribution: string; maxContribution: string; tokenAllocation: string;
  liquidityPercent: number; startsAt: string; endsAt: string; whitelist: string[];
  vesting: { tgePercent: number; cliffDays: number; durationDays: number } | null;
  refundPolicy: string | null; saleProgramId: string | null; totalRaised: string;
};
export type ProjectView = {
  id: string; slug: string; ownerId: string; name: string; tokenName: string; tokenSymbol: string; tokenMint: string | null;
  network: "devnet" | "mainnet"; description: string; logoUrl: string | null; bannerUrl: string | null;
  website: string | null; twitter: string | null; telegram: string | null; discord: string | null; whitepaper: string | null;
  roadmap: { title: string; description?: string; quarter?: string }[] | null;
  team: { name: string; role?: string; link?: string }[] | null;
  tokenomics: { label: string; percent: number }[] | null;
  termsVersion?: string | null; termsAcceptedAt?: string | null;
  status: ProjectStatus; featured: boolean; reviewNote: string | null; reviewedAt: string | null;
  launches: LaunchView[]; createdAt: string; updatedAt: string;
};
export const STATUS_TONE: Record<ProjectStatus, "neutral" | "signal" | "positive" | "negative" | "warning"> = {
  DRAFT: "neutral", PENDING_REVIEW: "signal", APPROVED: "positive", REJECTED: "negative", SUSPENDED: "warning",
};
/** Accepted contribution assets for planned sales. */
export const ACCEPTED = [
  { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", decimals: 9 },
  { mint: "EPjFWdd5AufLSSqeM2qutNh6vkVc1XXdMnmA8sP6zP1L", symbol: "USDC", decimals: 6 },
] as const;
export const acceptedInfo = (mint: string) => ACCEPTED.find((a) => a.mint === mint) ?? { mint, symbol: "?", decimals: 0 };
