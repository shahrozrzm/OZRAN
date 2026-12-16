/**
 * Launch Intelligence: reviews a bonding-curve launch configuration BEFORE it is signed.
 *
 * Rules, not a score. Each finding names the rule, the measured values, where the data came from and what to do.
 * A check whose data is missing is listed as unavailable; it is never treated as passing. Nothing here says a launch
 * is safe or will succeed. Methodology: docs/LAUNCH_INTELLIGENCE.md.
 */
import type { CreateCurveArgs } from "./curve";

export type IntelLevel = "risk" | "caution" | "info" | "good";
export type IntelSource = "config" | "mint" | "wallet" | "holders";
export type IntelFinding = { id: string; level: IntelLevel; source: IntelSource; values: Record<string, string | number> };
export type IntelInput = {
  args: CreateCurveArgs; now: number;
  supply: bigint; walletBalance: bigint; deposit: bigint; sold: bigint; poolSol: bigint;
  startPrice: number; gradPrice: number;
  mintAuthority: string | null; freezeAuthority: string | null; classic: boolean;
  /** Largest token accounts (getTokenLargestAccounts) with their owners where known; null when the lookup failed. */
  holders: { owner: string | null; amount: bigint }[] | null;
  creator: string | null;
};
export type IntelReport = { findings: IntelFinding[]; unavailable: string[]; checked: number };

const ORDER: Record<IntelLevel, number> = { risk: 0, caution: 1, info: 2, good: 3 };
/** Share of `whole` in percent with two decimals, as a number. */
export const share = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 10_000n) / whole) / 100 : 0);

export function analyzeLaunch(i: IntelInput): IntelReport {
  const f: IntelFinding[] = [];
  const unavailable: string[] = [];
  const a = i.args;
  const add = (id: string, level: IntelLevel, source: IntelSource, values: Record<string, string | number> = {}) => f.push({ id, level, source, values });

  // Mint
  if (i.mintAuthority) add("mintAuthority", "risk", "mint");
  if (i.freezeAuthority) add("freezeAuthority", "risk", "mint");
  if (!i.classic) add("token2022", "risk", "mint");

  // Allocation: what the creator keeps outside the curve, and what other wallets already hold
  const retainedPct = share(i.walletBalance > i.deposit ? i.walletBalance - i.deposit : 0n, i.supply);
  add("creatorRetained", retainedPct > 20 ? "risk" : retainedPct > 5 ? "caution" : "info", "wallet", { pct: retainedPct });
  const curvePct = share(a.curveSupply, i.supply);
  if (curvePct < 30) add("smallCurveShare", "caution", "config", { pct: curvePct });
  const outsidePct = share(i.supply > i.walletBalance ? i.supply - i.walletBalance : 0n, i.supply);
  if (outsidePct > 0) add("heldElsewhere", outsidePct > 10 ? "caution" : "info", "mint", { pct: outsidePct });

  if (i.holders == null) unavailable.push("holders");
  else {
    const others = i.holders.filter((h) => h.owner !== i.creator && h.amount > 0n);
    const top = others[0];
    if (top) {
      const pct = share(top.amount, i.supply);
      if (pct > 10) add("largeHolder", "caution", "holders", { pct });
    }
  }

  // Protection
  const anyProtection = a.protectionSeconds > 0 || a.maxBuySol > 0n || a.maxWalletTokens > 0n || a.protectionOneBuyPerSlot;
  if (!anyProtection) add("noProtection", "risk", "config");
  else {
    if (a.protectionSeconds > 0 && a.protectionMaxBuySol === 0n) add("windowWithoutBudget", "caution", "config", { min: Math.round(a.protectionSeconds / 60) });
    if (a.maxWalletTokens > 0n) add("walletCap", "good", "config", { pct: share(a.maxWalletTokens, i.supply) });
    if (a.protectionOneBuyPerSlot) add("oneBuyPerSlot", "good", "config");
  }
  if (a.startTs - i.now < 60 && a.protectionSeconds === 0) add("instantStart", "caution", "config");
  if (a.protectionNoSell && a.protectionSeconds > 0) add("noSellWindow", "caution", "config", { min: Math.round(a.protectionSeconds / 60) });
  if (a.maxSellTokens > 0n) add("sellCap", "caution", "config", { pct: share(a.maxSellTokens, i.supply) });

  // Fees
  const totalFeePct = (a.platformFeeBps + a.creatorFeeBps) / 100;
  add("fees", a.creatorFeeBps > 50 ? "caution" : "info", "config", { platform: a.platformFeeBps / 100, creator: a.creatorFeeBps / 100, total: totalFeePct });

  // Liquidity after graduation
  if (a.lpMode === "burn") add("lpBurned", "good", "config");
  else {
    const days = Math.round(a.lpLockSeconds / 86_400);
    add("lpLocked", days < 90 ? "caution" : "info", "config", { days });
  }
  const poolSol = Number(i.poolSol) / 1e9;
  if (poolSol < 2) add("thinPool", "caution", "config", { sol: poolSol });

  // Price path
  if (i.startPrice > 0 && i.gradPrice > 0) add("priceMultiple", "info", "config", { x: Math.round((i.gradPrice / i.startPrice) * 10) / 10 });
  const burnedPct = share(a.curveSupply - i.sold, a.curveSupply);
  if (burnedPct > 0) add("burnAtGraduation", "info", "config", { pct: burnedPct });

  // Rules evaluated: the fixed list below plus the holder lookup when it ran.
  const checked = 15 + (i.holders == null ? 0 : 1);
  return { findings: f.sort((x, y) => ORDER[x.level] - ORDER[y.level]), unavailable, checked };
}
