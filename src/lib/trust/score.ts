/**
 * OZRAN Trust Score: transparent, rule-based scoring of what can be read about a Solana token.
 *
 * Pure and isomorphic (used by the server report, the page that explains the rules, and the unit tests).
 * Rules: the score starts at 100 and each factor can only lower it (impact <= 0); the result is clamped to 0..100.
 * Missing data never adds points and never counts as proof of safety: a factor without data has status
 * "unavailable" and impact 0, and if a critical factor is unavailable the analysis is marked incomplete.
 * The score describes detected risk only. It is not a safety rating or a performance forecast.
 */

export type FactorStatus = "verified" | "estimated" | "unavailable";
export type FactorSource = "solana-rpc" | "metaplex" | "token-2022" | "raydium-cpmm" | "dexscreener" | "jupiter" | "none";
export type FactorKey =
  | "mintAuthority" | "freezeAuthority" | "extensions" | "topHolders" | "largestHolder" | "programHeld" | "creatorHolding"
  | "creatorHistory" | "liquidity" | "liquidityDepth" | "lpBurn" | "holderCount" | "metadata" | "age" | "tradePattern";

export interface Factor {
  key: FactorKey;
  /** Short machine code of the finding; the page shows the translated explanation for key + outcome. */
  outcome: string;
  /** The measured value (already formatted for display where it is a number with a unit). */
  value: string | number | null;
  /** Points taken off the score (0 or negative). */
  impact: number;
  status: FactorStatus;
  source: FactorSource;
  /** Critical factors: if unavailable, the analysis is incomplete. */
  critical: boolean;
}

export type RiskClass = "lower" | "moderate" | "elevated" | "high";

export interface TrustInput {
  network: "devnet" | "mainnet";
  program: "SPL_TOKEN" | "TOKEN_2022";
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string[];
  metadata: { source: "metaplex" | "token2022" | "none"; isMutable?: boolean } | null;
  /** Largest token accounts (up to 20, from getTokenLargestAccounts) or null if they could not be read. */
  holders: { owner: string | null; percent: number; ownerIsProgram: boolean }[] | null;
  creation: { blockTime: number | null; exact: boolean } | null;
  /** Fee payer of the mint's first transaction, only when that transaction is known exactly. */
  creator: string | null;
  /** Market data (mainnet only); null when unavailable. */
  market: { liquidityUsd: number | null; marketCapUsd: number | null; holders: number | null; buys24h: number | null; sells24h: number | null; organicScore: number | null } | null;
  /** LP burn of Raydium CPMM pools that could be read on chain; null when no such pool could be checked. */
  lp: { pools: number; burnedPct: number } | null;
  nowSec: number;
}

export const RISKY_EXTENSIONS: Record<string, number> = { permanentDelegate: -25, transferHook: -15 };
export const CAUTION_EXTENSIONS: Record<string, number> = { transferFeeConfig: -5, defaultAccountState: -5, nonTransferable: -5, mintCloseAuthority: -5 };

/** Step rule: the first threshold that `v` exceeds gives the penalty. Thresholds in descending order. */
const step = (v: number, rules: [number, number][]) => rules.find(([t]) => v > t)?.[1] ?? 0;
const pct = (v: number) => Math.round(v * 100) / 100;

export function classify(score: number): RiskClass {
  if (score >= 80) return "lower";
  if (score >= 60) return "moderate";
  if (score >= 40) return "elevated";
  return "high";
}

export function computeFactors(i: TrustInput): Factor[] {
  const f: Factor[] = [];
  const add = (x: Factor) => f.push(x);

  add({ key: "mintAuthority", outcome: i.mintAuthority ? "present" : "revoked", value: i.mintAuthority, impact: i.mintAuthority ? -25 : 0, status: "verified", source: "solana-rpc", critical: true });
  add({ key: "freezeAuthority", outcome: i.freezeAuthority ? "present" : "revoked", value: i.freezeAuthority, impact: i.freezeAuthority ? -20 : 0, status: "verified", source: "solana-rpc", critical: true });

  if (i.program === "TOKEN_2022") {
    const risky = i.extensions.filter((e) => e in RISKY_EXTENSIONS);
    const caution = i.extensions.filter((e) => e in CAUTION_EXTENSIONS);
    const impact = risky.reduce((a, e) => a + RISKY_EXTENSIONS[e], 0) + Math.max(-15, caution.reduce((a, e) => a + CAUTION_EXTENSIONS[e], 0));
    add({ key: "extensions", outcome: risky.length ? "risky" : caution.length ? "caution" : "none", value: [...risky, ...caution].join(", ") || null, impact, status: "verified", source: "token-2022", critical: false });
  } else {
    add({ key: "extensions", outcome: "classic", value: null, impact: 0, status: "verified", source: "solana-rpc", critical: false });
  }

  if (!i.holders) {
    add({ key: "topHolders", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "solana-rpc", critical: true });
    add({ key: "largestHolder", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "solana-rpc", critical: false });
  } else {
    // Program-owned accounts (pool vaults, lockers, vesting) are not wallets: they are reported separately.
    const wallets = i.holders.filter((h) => !h.ownerIsProgram);
    const top10 = pct(wallets.slice(0, 10).reduce((a, h) => a + h.percent, 0));
    add({ key: "topHolders", outcome: top10 > 50 ? "high" : top10 > 30 ? "elevated" : top10 > 15 ? "moderate" : "low", value: top10, impact: step(top10, [[50, -20], [30, -10], [15, -5]]), status: "verified", source: "solana-rpc", critical: true });
    const largest = pct(wallets[0]?.percent ?? 0);
    add({ key: "largestHolder", outcome: largest > 20 ? "high" : largest > 10 ? "elevated" : largest > 5 ? "moderate" : "low", value: largest, impact: step(largest, [[20, -15], [10, -7], [5, -3]]), status: "verified", source: "solana-rpc", critical: false });
    const programHeld = pct(i.holders.filter((h) => h.ownerIsProgram).reduce((a, h) => a + h.percent, 0));
    add({ key: "programHeld", outcome: "info", value: programHeld, impact: 0, status: "verified", source: "solana-rpc", critical: false });
  }

  if (!i.creator || !i.holders) {
    add({ key: "creatorHolding", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "solana-rpc", critical: false });
  } else {
    const held = pct(i.holders.filter((h) => h.owner === i.creator).reduce((a, h) => a + h.percent, 0));
    add({ key: "creatorHolding", outcome: held > 10 ? "high" : held > 5 ? "elevated" : held > 0 ? "some" : "none", value: held, impact: step(held, [[10, -10], [5, -5]]), status: "verified", source: "solana-rpc", critical: false });
  }
  // Other tokens launched by the creator would need a full history index, which standard RPC does not offer.
  add({ key: "creatorHistory", outcome: "unavailable", value: i.creator, impact: 0, status: "unavailable", source: "none", critical: false });

  const m = i.market;
  if (i.network !== "mainnet") {
    add({ key: "liquidity", outcome: "devnet", value: null, impact: 0, status: "unavailable", source: "none", critical: true });
  } else if (m?.liquidityUsd == null) {
    add({ key: "liquidity", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "dexscreener", critical: true });
  } else {
    const l = m.liquidityUsd;
    add({ key: "liquidity", outcome: l < 10_000 ? "veryLow" : l < 50_000 ? "low" : l < 250_000 ? "moderate" : "deep", value: Math.round(l), impact: l < 10_000 ? -20 : l < 50_000 ? -10 : l < 250_000 ? -5 : 0, status: "estimated", source: "dexscreener", critical: true });
  }
  if (m?.liquidityUsd != null && m.marketCapUsd != null && m.marketCapUsd > 0) {
    const ratio = pct((m.liquidityUsd / m.marketCapUsd) * 100);
    add({ key: "liquidityDepth", outcome: ratio < 2 ? "thin" : ratio < 5 ? "low" : "ok", value: ratio, impact: ratio < 2 ? -10 : ratio < 5 ? -5 : 0, status: "estimated", source: "dexscreener", critical: false });
  } else {
    add({ key: "liquidityDepth", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "dexscreener", critical: false });
  }
  if (!i.lp) {
    add({ key: "lpBurn", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "raydium-cpmm", critical: false });
  } else {
    const b = pct(i.lp.burnedPct);
    add({ key: "lpBurn", outcome: b >= 95 ? "burned" : b > 0 ? "partly" : "notBurned", value: b, impact: b >= 95 ? 0 : -5, status: "verified", source: "raydium-cpmm", critical: false });
  }

  if (m?.holders == null) {
    add({ key: "holderCount", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "jupiter", critical: false });
  } else {
    add({ key: "holderCount", outcome: m.holders < 100 ? "veryFew" : m.holders < 1000 ? "few" : "many", value: m.holders, impact: m.holders < 100 ? -10 : m.holders < 1000 ? -5 : 0, status: "estimated", source: "jupiter", critical: false });
  }

  const md = i.metadata;
  if (!md || md.source === "none") add({ key: "metadata", outcome: "missing", value: null, impact: -5, status: "verified", source: "metaplex", critical: false });
  else add({ key: "metadata", outcome: md.isMutable ? "mutable" : "immutable", value: null, impact: md.isMutable ? -5 : 0, status: "verified", source: md.source === "token2022" ? "token-2022" : "metaplex", critical: false });

  if (!i.creation?.blockTime) {
    add({ key: "age", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "solana-rpc", critical: false });
  } else {
    const days = Math.max(0, Math.floor((i.nowSec - i.creation.blockTime) / 86_400));
    if (i.creation.exact) add({ key: "age", outcome: days < 1 ? "veryNew" : days < 7 ? "new" : "established", value: days, impact: days < 1 ? -10 : days < 7 ? -5 : 0, status: "verified", source: "solana-rpc", critical: false });
    else add({ key: "age", outcome: "atLeast", value: days, impact: 0, status: "estimated", source: "solana-rpc", critical: false });
  }

  if (m?.buys24h == null || m.sells24h == null) {
    add({ key: "tradePattern", outcome: "unavailable", value: null, impact: 0, status: "unavailable", source: "dexscreener", critical: false });
  } else if (m.buys24h >= 50 && m.sells24h === 0) {
    add({ key: "tradePattern", outcome: "noSells", value: `${m.buys24h}/${m.sells24h}`, impact: -20, status: "estimated", source: "dexscreener", critical: false });
  } else {
    const lowOrganic = m.organicScore != null && m.organicScore < 20;
    add({ key: "tradePattern", outcome: lowOrganic ? "lowOrganic" : "normal", value: `${m.buys24h}/${m.sells24h}`, impact: lowOrganic ? -5 : 0, status: "estimated", source: lowOrganic ? "jupiter" : "dexscreener", critical: false });
  }
  return f;
}

export interface TrustResult { score: number; riskClass: RiskClass; complete: boolean; missing: FactorKey[]; factors: Factor[] }

export function trustScore(i: TrustInput): TrustResult {
  const factors = computeFactors(i);
  const score = Math.max(0, Math.min(100, 100 + factors.reduce((a, x) => a + x.impact, 0)));
  const missing = factors.filter((x) => x.critical && x.status === "unavailable").map((x) => x.key);
  return { score, riskClass: classify(score), complete: missing.length === 0, missing, factors };
}
