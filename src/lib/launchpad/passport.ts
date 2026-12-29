/**
 * Launch Integrity Passport and Live Sale Room: pure functions over data read from the chain.
 *
 * Every input comes from an RPC read (the sale account, the mint, the token vault, the contribution accounts and the
 * sale's recent transactions). Nothing a project owner types is used. The same inputs always give the same passport
 * and the same fingerprint, so anyone can re-run it against the same slot and compare.
 */
import bs58 from "bs58";
import { BPS, IX, tokensFor, type SaleState } from "./program";

export type CheckState = "pass" | "warn" | "fail" | "info";
export type PassportCheck = { key: string; state: CheckState; weight: number; values?: Record<string, string | number> };
export type MintFacts = { mintAuthority: string | null; freezeAuthority: string | null; supply: bigint; decimals: number };
export type Concentration = { count: number; total: bigint; top1Pct: number; top10Pct: number; hhi: number; buckets: number[] };

/** Contribution-size buckets in SOL: <0.1, 0.1–1, 1–10, 10–100, ≥100. */
export const BUCKET_EDGES_SOL = [0.1, 1, 10, 100];

const pct = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 1_000_000n) / whole) / 10_000);

export function concentration(amounts: bigint[]): Concentration {
  const a = amounts.filter((x) => x > 0n).sort((x, y) => (y > x ? 1 : y < x ? -1 : 0));
  const total = a.reduce((s, x) => s + x, 0n);
  const buckets = [0, 0, 0, 0, 0];
  for (const x of a) {
    const sol = Number(x) / 1e9;
    const i = BUCKET_EDGES_SOL.findIndex((e) => sol < e);
    buckets[i === -1 ? 4 : i]++;
  }
  // Herfindahl–Hirschman index on shares, 0–10,000 (10,000 = a single contributor).
  const hhi = total === 0n ? 0 : Math.round(a.reduce((s, x) => s + (pct(x, total) ** 2), 0));
  return { count: a.length, total, top1Pct: pct(a[0] ?? 0n, total), top10Pct: pct(a.slice(0, 10).reduce((s, x) => s + x, 0n), total), hhi, buckets };
}

export type PassportInput = { sale: SaleState; mint: MintFacts | null; vaultTokens: bigint | null; contributions: bigint[]; now: number };

/**
 * The checks, each with a weight. The score is the weighted share of passed checks (a warning counts half); info
 * checks carry no weight. A failed critical check caps the grade at "D" whatever the score.
 */
export function buildPassport({ sale: s, mint, vaultTokens, contributions, now }: PassportInput) {
  const checks: PassportCheck[] = [];
  const owedAtCap = tokensFor(s.hardCap, s.rateNum, s.rateDen);
  // Before finalisation the vault must hold enough for a full sale; after it, what is still owed to buyers.
  const owed = s.finalized ? s.totalEntitled - s.totalClaimed : owedAtCap;
  checks.push({ key: "program", state: "pass", weight: 2 });
  // A cancelled sale, or one that missed its soft cap, owes buyers SOL refunds rather than tokens.
  const noTokensOwed = s.cancelled || (!s.finalized && now >= s.endTs && s.totalRaised < s.softCap);
  checks.push(noTokensOwed
    ? { key: "deposit", state: "info", weight: 0, values: { owed: "0", held: (vaultTokens ?? 0n).toString() } }
    : vaultTokens === null
      ? { key: "deposit", state: "fail", weight: 4, values: { owed: owed.toString(), held: "0" } }
      : { key: "deposit", state: vaultTokens >= owed ? "pass" : "fail", weight: 4, values: { owed: owed.toString(), held: vaultTokens.toString() } });
  checks.push(!mint ? { key: "mintAuthority", state: "fail", weight: 3 } : { key: "mintAuthority", state: mint.mintAuthority ? "warn" : "pass", weight: 3 });
  checks.push(!mint ? { key: "freezeAuthority", state: "fail", weight: 2 } : { key: "freezeAuthority", state: mint.freezeAuthority ? "warn" : "pass", weight: 2 });
  const softPct = pct(s.softCap, s.hardCap);
  checks.push({ key: "softCap", state: softPct >= 20 ? "pass" : "warn", weight: 2, values: { pct: Math.round(softPct) } });
  const walletPct = pct(s.maxPerWallet, s.hardCap);
  checks.push({ key: "walletCap", state: walletPct <= 5 ? "pass" : walletPct <= 20 ? "warn" : "fail", weight: 2, values: { pct: Math.round(walletPct * 100) / 100 } });
  const instant = Number(s.tgeBps) >= Number(BPS);
  checks.push({ key: "vesting", state: "info", weight: 0, values: { tge: s.tgeBps / 100, cliffDays: Math.round(s.cliffSeconds / 86400), days: Math.round(s.vestingSeconds / 86400), instant: instant ? 1 : 0 } });
  checks.push({ key: "guardian", state: s.guardian ? "info" : "pass", weight: 1 });
  const c = concentration(contributions);
  checks.push(c.count < 5
    ? { key: "concentration", state: "info", weight: 0, values: { count: c.count } }
    : { key: "concentration", state: c.top10Pct <= 50 ? "pass" : c.top10Pct <= 80 ? "warn" : "fail", weight: 2, values: { top10: Math.round(c.top10Pct), count: c.count } });
  checks.push({ key: "refunds", state: "pass", weight: 2 });
  checks.push({ key: "paused", state: s.paused ? "warn" : "pass", weight: 1 });

  const weighted = checks.filter((x) => x.weight > 0);
  const max = weighted.reduce((a, x) => a + x.weight, 0);
  const got = weighted.reduce((a, x) => a + (x.state === "pass" ? x.weight : x.state === "warn" ? x.weight / 2 : 0), 0);
  const score = max ? Math.round((got / max) * 100) : 0;
  const criticalFail = checks.some((x) => x.state === "fail" && (x.key === "deposit" || x.key === "mintAuthority"));
  let grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : "D";
  if (criticalFail) grade = "D";
  return { checks, score, grade, concentration: c, evaluatedAt: now };
}

/** Canonical JSON (sorted keys, bigint as string) so the fingerprint does not depend on property order. */
export function canonical(v: unknown): string {
  if (typeof v === "bigint") return JSON.stringify(v.toString());
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

export async function fingerprint(v: unknown) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(v)));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ------------------------------------------------------------------ live activity

const IX_BY_DISC = new Map(Object.entries(IX).map(([name, disc]) => [Buffer.from(disc).toString("hex"), name]));

/** Name of a launchpad instruction from its base58 data, or null. */
export function ixName(dataB58: string): string | null {
  try { return IX_BY_DISC.get(Buffer.from(bs58.decode(dataB58).subarray(0, 8)).toString("hex")) ?? null; } catch { return null; }
}

type TokBal = { accountIndex: number; mint: string; uiTokenAmount: { amount: string } };
export type ActivityTx = {
  blockTime?: number | null;
  meta: { err: unknown; preTokenBalances?: TokBal[]; postTokenBalances?: TokBal[] } | null;
  transaction: { signatures: string[]; message: { accountKeys: { pubkey: string; signer: boolean }[]; instructions: { programId: string; data?: string }[] } };
};
export type Activity = { signature: string; time: number | null; kind: string; wallet: string; lamports: string; failed: boolean };

/** One activity row from a sale transaction: which launchpad instruction ran, who signed, how much SOL moved in the quote vault. */
export function activityFromTx(tx: ActivityTx, programId: string, quoteVault: string): Activity | null {
  const ix = tx.transaction.message.instructions.find((i) => i.programId === programId && i.data);
  const kind = ix?.data ? ixName(ix.data) : null;
  if (!kind) return null;
  const keys = tx.transaction.message.accountKeys;
  const idx = keys.findIndex((k) => k.pubkey === quoteVault);
  const bal = (list?: TokBal[]) => BigInt(list?.find((b) => b.accountIndex === idx)?.uiTokenAmount.amount ?? "0");
  const delta = idx === -1 ? 0n : bal(tx.meta?.postTokenBalances) - bal(tx.meta?.preTokenBalances);
  return {
    signature: tx.transaction.signatures[0], time: tx.blockTime ?? null, kind,
    wallet: keys[0]?.pubkey ?? "", lamports: (delta < 0n ? -delta : delta).toString(), failed: !!tx.meta?.err,
  };
}
