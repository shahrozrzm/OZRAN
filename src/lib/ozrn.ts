import bs58 from "bs58";

/**
 * The official $OZRN mint. Empty until the token is launched; set NEXT_PUBLIC_OZRN_MINT (at build time) to the address
 * announced on the official channels. Invalid values are ignored. Setting it only shows the token: buying and selling
 * on the hub also needs every check in OZRN_CHECKS.
 */
function parseMint(v: string | undefined): string | null {
  const mint = v?.trim();
  if (!mint) return null;
  // An address is 32 bytes. Decoded here rather than with web3.js, which would add 90 KB to the public token page.
  try { return bs58.decode(mint).length === 32 ? mint : null; } catch { return null; }
}
export const OZRN_MINT = parseMint(process.env.NEXT_PUBLIC_OZRN_MINT);
export const OZRN_SYMBOL = "OZRN";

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
/** The token's curve on pump.fun: sold out or not, and the share sold (null = cannot be worked out). */
export type PumpState = { complete: boolean; soldPct: number | null };
export const pumpUrl = (mint: string) => `https://pump.fun/coin/${mint}`;
/**
 * What the page may say about pump.fun. Its addresses end in "pump", so for any other address "could not be read" is not a
 * reason to name it: $OZRN may be made elsewhere (BUG-132).
 */
export const pumpShown = (mint: string | null, pump: PumpState | null | undefined) => (pump === undefined && !mint?.endsWith("pump") ? null : pump);
/** `pump`: null = not created on pump.fun, undefined = could not be read now. */
export type OzrnState = { mint: string | null; pump?: PumpState | null; checks: OzrnChecks; tradingOpen: boolean; onChain: OzrnOnChain | null; checkedAt: string };

/**
 * The planned supply and allocation, chosen by the owner on 2026-12-27. A plan, not balances: no token exists. Only the
 * owner changes it, in a reviewed commit. `lockMonths`: released in equal monthly parts over that time. The team share
 * includes marketing and is not locked, which the page says.
 */
export const TOKENOMICS = {
  decidedAt: "2026-12-27",
  supply: 1_000_000_000,
  lockMonths: 24,
  allocations: [
    { key: "community", percent: 70, locked: false },
    { key: "treasury", percent: 10, locked: true },
    { key: "team", percent: 20, locked: false },
  ],
} as const;

/** Areas where $OZRN may get a use. A status changes only when the use exists; see UTILITY_STATUSES. */
export const UTILITY_STATUSES = ["available", "testing", "inDevelopment", "planned", "notAvailable"] as const;
export type UtilityStatus = (typeof UTILITY_STATUSES)[number];
export const UTILITIES: { key: "services" | "fees" | "participation" | "community"; status: UtilityStatus }[] = [
  { key: "services", status: "notAvailable" },
  { key: "fees", status: "notAvailable" },
  { key: "participation", status: "notAvailable" },
  { key: "community", status: "notAvailable" },
];
