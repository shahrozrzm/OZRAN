import { PublicKey } from "@solana/web3.js";

/**
 * The official $OZRN mint. Empty until the token is launched; set NEXT_PUBLIC_OZRN_MINT (at build time) to the address
 * announced on the official channels. Invalid values are ignored. Setting it only shows the token: buying and selling
 * on the hub also needs every check in OZRN_CHECKS.
 */
function parseMint(v: string | undefined): string | null {
  if (!v) return null;
  try { return new PublicKey(v.trim()).toBase58(); } catch { return null; }
}
export const OZRN_MINT = parseMint(process.env.NEXT_PUBLIC_OZRN_MINT);
export const OZRN_SYMBOL = "OZRN";
/** Supply of every token created on pump.fun, the planned launch venue. A plan, not an on-chain fact, until launch. */
export const OZRN_SUPPLY = 1_000_000_000;
export const pumpFunUrl = (mint: string) => `https://pump.fun/coin/${mint}`;

/**
 * What must be true before the hub opens Buy and Sell, in the order shown on the page. The first three are decisions
 * (configuration changed in a reviewed commit and deploy); the rest are read from the chain and the market.
 */
export const OZRN_CHECKS = ["mintSet", "mainnet", "authorized", "mintOnChain", "metadata", "noMintAuthority", "noFreezeAuthority", "pool", "route"] as const;
export type OzrnCheck = (typeof OZRN_CHECKS)[number];
/** null = could not be checked now (provider or RPC down): counts as not passed. */
export type OzrnChecks = Record<OzrnCheck, boolean | null>;
export const PRE_LAUNCH_CHECKS = Object.fromEntries(OZRN_CHECKS.map((c) => [c, false])) as OzrnChecks;
export const tradingOpen = (c: OzrnChecks) => OZRN_CHECKS.every((k) => c[k] === true);

export type OzrnOnChain = {
  program: "SPL_TOKEN" | "TOKEN_2022"; decimals: number; supply: string; mintAuthority: string | null; freezeAuthority: string | null;
  updateAuthority: string | null; name: string | null; symbol: string | null; uri: string | null;
};
export type OzrnState = { mint: string | null; checks: OzrnChecks; tradingOpen: boolean; onChain: OzrnOnChain | null; checkedAt: string };
export type OzrnTrade = { signature: string; kind: "buy" | "sell"; amount: number; usd: number | null; wallet: string; time: string };

/**
 * Approved tokenomics. null = not approved: the page then says "under development" and shows no numbers. Only the owner
 * approves an allocation; it is entered here in a reviewed commit with the date and the public source of the decision.
 */
export type Tokenomics = { approvedAt: string; source: string; allocations: { key: (typeof ALLOCATIONS)[number]; percent: number }[] };
export const ALLOCATIONS = ["liquidity", "community", "development", "treasury", "creator"] as const;
export const TOKENOMICS: Tokenomics | null = null;

/** Areas where $OZRN may get a use. A status changes only when the use exists; see UTILITY_STATUSES. */
export const UTILITY_STATUSES = ["available", "testing", "inDevelopment", "planned", "notAvailable"] as const;
export type UtilityStatus = (typeof UTILITY_STATUSES)[number];
export const UTILITIES: { key: "services" | "fees" | "participation" | "community"; status: UtilityStatus }[] = [
  { key: "services", status: "notAvailable" },
  { key: "fees", status: "notAvailable" },
  { key: "participation", status: "notAvailable" },
  { key: "community", status: "notAvailable" },
];
