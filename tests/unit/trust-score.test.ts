import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import en from "@/messages/en.json";
import { classify, computeFactors, trustScore, type TrustInput } from "@/lib/trust/score";

const NOW = 1_800_000_000;
const W = (percent: number, owner = `w${percent}`) => ({ owner, percent, ownerIsProgram: false });
const P = (percent: number) => ({ owner: `p${percent}`, percent, ownerIsProgram: true });

/** A token with every factor measured and nothing alarming: the score must be 100. */
const clean = (over: Partial<TrustInput> = {}): TrustInput => ({
  network: "mainnet", program: "SPL_TOKEN", mintAuthority: null, freezeAuthority: null, extensions: [],
  metadata: { source: "metaplex", isMutable: false },
  holders: [W(3), W(2), W(2), W(1), W(1), W(1), W(1), W(1), W(1), W(1), P(40)],
  creation: { blockTime: NOW - 30 * 86_400, exact: true }, creator: "creator1",
  market: { liquidityUsd: 1_000_000, marketCapUsd: 10_000_000, holders: 5_000, buys24h: 300, sells24h: 280, organicScore: 80 },
  lp: { pools: 1, burnedPct: 99.5 }, nowSec: NOW, ...over,
});
const factor = (i: TrustInput, key: string) => computeFactors(i).find((f) => f.key === key)!;

type Oz = NonNullable<TrustInput["ozran"]>;
const migrated = (over: Partial<NonNullable<Oz["curve"]>> = {}): Oz["curve"] => ({ phase: "MIGRATED", lpMode: "burn", lpWithdrawn: false, lpUnlockAt: null, lpBurnedPct: 99.9, lpLockedPct: 0, ...over });
const creatorRec = (over: Partial<NonNullable<Oz["creator"]>> = {}): Oz["creator"] => ({ wallet: "creator1", history: "limited", launches: 2, suspended: 0, lpWithdrawn: 0, creatorSoldPct: null, ...over });
const oz = (over: Partial<Oz> = {}): Oz => ({ curve: null, vesting: null, creator: null, ...over });
/** One OZRAN input per outcome of the three OZRAN factors (also used for the message-coverage check). */
const OZ_CASES: Oz[] = [
  oz(), oz({ curve: { ...migrated()!, phase: "ACTIVE" } }), oz({ curve: migrated() }), oz({ curve: migrated({ lpBurnedPct: 50 }) }), oz({ curve: migrated({ lpBurnedPct: null }) }),
  oz({ curve: migrated({ lpMode: "lock", lpBurnedPct: 0, lpLockedPct: 99.9, lpUnlockAt: NOW + 3 * 86_400 }) }),
  oz({ curve: migrated({ lpMode: "lock", lpBurnedPct: 0, lpLockedPct: 99.9, lpUnlockAt: NOW - 1 }) }),
  oz({ curve: migrated({ lpMode: "lock", lpWithdrawn: true }) }), oz({ curve: migrated({ lpMode: "lock", lpLockedPct: null, lpUnlockAt: NOW + 1 }) }),
  oz({ vesting: { hasDeclaration: false, statuses: [], totalLockedPct: 0 } }), oz({ vesting: { hasDeclaration: false, statuses: ["notExpected"], totalLockedPct: 5 } }),
  oz({ vesting: { hasDeclaration: true, statuses: ["notExpected"], totalLockedPct: 0 } }), oz({ vesting: { hasDeclaration: true, statuses: ["covered", "none"], totalLockedPct: 10 } }),
  oz({ vesting: { hasDeclaration: true, statuses: ["partial", "covered"], totalLockedPct: 10 } }), oz({ vesting: { hasDeclaration: true, statuses: ["covered", "notExpected"], totalLockedPct: 20 } }),
  oz({ creator: creatorRec({ suspended: 1, creatorSoldPct: 95 }) }), oz({ creator: creatorRec({ creatorSoldPct: 85, lpWithdrawn: 1 }) }), oz({ creator: creatorRec({ lpWithdrawn: 1 }) }),
  oz({ creator: creatorRec({ history: "none", launches: 0 }) }), oz({ creator: creatorRec() }),
];

describe("Trust Score rules", () => {
  it("a clean, fully measured token scores 100 and is complete", () => {
    const r = trustScore(clean());
    expect(r.score).toBe(100);
    expect(r.riskClass).toBe("lower");
    expect(r.complete).toBe(true);
    expect(r.missing).toEqual([]);
    for (const f of r.factors) expect(f.impact).toBeLessThanOrEqual(0);
  });

  it("classification ranges are 80-100, 60-79, 40-59, 0-39", () => {
    expect([100, 80, 79.99, 60, 59, 40, 39, 0].map(classify)).toEqual(["lower", "lower", "moderate", "moderate", "elevated", "elevated", "high", "high"]);
  });

  it("mint and freeze authorities cost 25 and 20 points", () => {
    expect(factor(clean({ mintAuthority: "a" }), "mintAuthority")).toMatchObject({ impact: -25, outcome: "present", status: "verified" });
    expect(factor(clean({ freezeAuthority: "a" }), "freezeAuthority")).toMatchObject({ impact: -20, outcome: "present" });
    expect(trustScore(clean({ mintAuthority: "a", freezeAuthority: "b" })).score).toBe(55);
  });

  it("Token-2022 extensions: risky ones in full, caution ones capped at -15", () => {
    const t = (extensions: string[]) => factor(clean({ program: "TOKEN_2022", extensions }), "extensions");
    expect(t(["permanentDelegate"]).impact).toBe(-25);
    expect(t(["transferHook", "permanentDelegate"])).toMatchObject({ impact: -40, outcome: "risky" });
    expect(t(["transferFeeConfig", "defaultAccountState", "nonTransferable", "mintCloseAuthority"])).toMatchObject({ impact: -15, outcome: "caution" });
    expect(t(["metadataPointer", "tokenMetadata"])).toMatchObject({ impact: 0, outcome: "none" });
    expect(factor(clean(), "extensions").outcome).toBe("classic");
  });

  it("holder concentration boundaries (strictly above the threshold) and program accounts excluded", () => {
    const top = (p: number) => factor(clean({ holders: [W(p)] }), "topHolders");
    expect([15, 15.01, 30, 30.01, 50, 50.01].map((p) => top(p).impact)).toEqual([0, -5, -5, -10, -10, -20]);
    const big = (p: number) => factor(clean({ holders: [W(p)] }), "largestHolder").impact;
    expect([5, 5.01, 10, 10.01, 20, 20.01].map(big)).toEqual([0, -3, -3, -7, -7, -15]);
    // A pool vault with 90% is not a wallet: it does not count as concentration.
    const r = computeFactors(clean({ holders: [P(90), W(4), W(3)] }));
    expect(r.find((f) => f.key === "topHolders")).toMatchObject({ value: 7, impact: 0 });
    expect(r.find((f) => f.key === "largestHolder")).toMatchObject({ value: 4, impact: 0 });
    expect(r.find((f) => f.key === "programHeld")).toMatchObject({ value: 90, impact: 0, outcome: "info" });
    // Only the ten largest wallets count.
    expect(factor(clean({ holders: Array.from({ length: 15 }, (_, i) => W(4, `x${i}`)) }), "topHolders").value).toBe(40);
  });

  it("creator holding is measured only when the creator is known", () => {
    expect(factor(clean({ holders: [W(12, "creator1")] }), "creatorHolding")).toMatchObject({ impact: -10, outcome: "high" });
    expect(factor(clean({ holders: [W(6, "creator1")] }), "creatorHolding")).toMatchObject({ impact: -5, outcome: "elevated" });
    expect(factor(clean(), "creatorHolding")).toMatchObject({ impact: 0, outcome: "none", status: "verified" });
    expect(factor(clean({ creator: null, holders: [W(12, "creator1")] }), "creatorHolding")).toMatchObject({ impact: 0, status: "unavailable" });
    expect(factor(clean(), "creatorHistory")).toMatchObject({ impact: 0, status: "unavailable", source: "none" });
  });

  it("liquidity, depth, holder count, age, metadata and trade pattern penalties", () => {
    const liq = (l: number) => factor(clean({ market: { ...clean().market!, liquidityUsd: l, marketCapUsd: l * 10 } }), "liquidity").impact;
    expect([9_999, 10_000, 49_999, 50_000, 249_999, 250_000].map(liq)).toEqual([-20, -10, -10, -5, -5, 0]);
    const depth = (mc: number) => factor(clean({ market: { ...clean().market!, liquidityUsd: 1_000_000, marketCapUsd: mc } }), "liquidityDepth").impact;
    expect([100_000_000, 30_000_000, 10_000_000].map(depth)).toEqual([-10, -5, 0]);
    const holders = (h: number) => factor(clean({ market: { ...clean().market!, holders: h } }), "holderCount").impact;
    expect([99, 100, 999, 1000].map(holders)).toEqual([-10, -5, -5, 0]);
    const age = (days: number, exact = true) => factor(clean({ creation: { blockTime: NOW - days * 86_400, exact } }), "age");
    expect([0, 1, 6, 7].map((d) => age(d).impact)).toEqual([-10, -5, -5, 0]);
    expect(age(0, false)).toMatchObject({ impact: 0, outcome: "atLeast", status: "estimated" });
    expect(factor(clean({ metadata: { source: "none" } }), "metadata").impact).toBe(-5);
    expect(factor(clean({ metadata: null }), "metadata")).toMatchObject({ impact: 0, status: "unavailable" }); // the record could not be read (BUG-150)
    expect(factor(clean({ metadata: { source: "metaplex", isMutable: true } }), "metadata").impact).toBe(-5);
    const trade = (buys: number, sells: number, organic: number | null = 80) => factor(clean({ market: { ...clean().market!, buys24h: buys, sells24h: sells, organicScore: organic } }), "tradePattern");
    expect(trade(50, 0)).toMatchObject({ impact: -20, outcome: "noSells" });
    expect(trade(49, 0).impact).toBe(0);
    expect(trade(100, 50, 10)).toMatchObject({ impact: -5, outcome: "lowOrganic" });
    expect(trade(100, 50, null).impact).toBe(0);
    const lp = (b: number) => factor(clean({ lp: { pools: 1, burnedPct: b } }), "lpBurn");
    expect(lp(95)).toMatchObject({ impact: 0, outcome: "burned" });
    expect(lp(94.99)).toMatchObject({ impact: -5, outcome: "partly" });
    expect(lp(0)).toMatchObject({ impact: -5, outcome: "notBurned" });
  });

  it("missing data never adds points, never counts as safe, and marks the analysis incomplete", () => {
    const r = trustScore(clean({ holders: null, market: null, lp: null, creation: null, creator: null }));
    expect(r.complete).toBe(false);
    expect(r.missing).toEqual(["topHolders", "liquidity"]);
    for (const f of r.factors.filter((x) => x.status === "unavailable")) expect(f.impact).toBe(0);
    expect(r.factors.find((f) => f.key === "liquidity")).toMatchObject({ status: "unavailable", outcome: "unavailable" });
    // Missing data must not make a risky token look better than the same token with its data.
    const risky = { mintAuthority: "a", freezeAuthority: "b" };
    const withoutHolders = trustScore(clean({ ...risky, holders: null }));
    expect(withoutHolders.score).toBeLessThanOrEqual(trustScore(clean(risky)).score);
    expect(withoutHolders.score).toBeLessThan(trustScore(clean({ holders: null })).score);
  });

  it("devnet has no market data: liquidity is unavailable (not zero) and the report is incomplete", () => {
    const r = trustScore(clean({ network: "devnet", market: null, lp: null }));
    expect(r.factors.find((f) => f.key === "liquidity")).toMatchObject({ outcome: "devnet", impact: 0, status: "unavailable" });
    expect(r.complete).toBe(false);
  });

  it("the score is clamped to 0", () => {
    const r = trustScore(clean({
      mintAuthority: "a", freezeAuthority: "b", program: "TOKEN_2022", extensions: ["permanentDelegate", "transferHook"], holders: [W(60, "creator1")],
      market: { liquidityUsd: 100, marketCapUsd: 1_000_000, holders: 3, buys24h: 80, sells24h: 0, organicScore: 1 },
    }));
    expect(r.score).toBe(0);
    expect(r.riskClass).toBe("high");
  });

  it("every factor key, outcome, status, source and limitation has an English text", () => {
    const ts = en.trustScore as unknown as Record<string, Record<string, unknown>>;
    const inputs: TrustInput[] = [
      clean(), clean({ mintAuthority: "a", freezeAuthority: "b", program: "TOKEN_2022", extensions: ["permanentDelegate", "transferFeeConfig"], holders: [W(60, "creator1")], metadata: { source: "token2022", isMutable: true } }),
      clean({ program: "TOKEN_2022", extensions: ["transferFeeConfig"] }), clean({ program: "TOKEN_2022", extensions: [] }),
      clean({ holders: [W(35, "creator1")] }), clean({ holders: [W(8, "creator1"), W(12)] }), clean({ holders: [W(18), W(2, "creator1")] }),
      clean({ holders: null, market: null, lp: null, creation: null, creator: null, metadata: null }), clean({ network: "devnet", market: null }), clean({ metadata: { source: "none" } }),
      ...[5_000, 20_000, 100_000].map((l) => clean({ market: { liquidityUsd: l, marketCapUsd: l * 30, holders: 50, buys24h: 60, sells24h: 0, organicScore: null } })),
      clean({ market: { liquidityUsd: 1e6, marketCapUsd: 1e6 * 25, holders: 500, buys24h: 10, sells24h: 5, organicScore: 5 } }),
      clean({ market: { liquidityUsd: null, marketCapUsd: null, holders: null, buys24h: null, sells24h: null, organicScore: null } }),
      clean({ market: { liquidityUsd: 1e6, marketCapUsd: 1e9, holders: 5_000, buys24h: 10, sells24h: 5, organicScore: 50 } }),
      clean({ lp: { pools: 1, burnedPct: 50 } }), clean({ lp: { pools: 1, burnedPct: 0 } }),
      ...[0, 3].map((d) => clean({ creation: { blockTime: NOW - d * 86_400, exact: true } })), clean({ creation: { blockTime: NOW, exact: false } }),
      ...OZ_CASES.map((ozran) => clean({ ozran, lp: { pools: 1, burnedPct: 0 } })),
    ];
    const seen = new Set<string>();
    for (const i of inputs) for (const f of computeFactors(i)) {
      const block = (ts.factor as Record<string, Record<string, string>>)[f.key];
      expect(block?.title, f.key).toBeTruthy();
      expect(block?.[f.outcome], `${f.key}.${f.outcome}`).toBeTruthy();
      expect((ts.status as Record<string, string>)[f.status]).toBeTruthy();
      expect((ts.source as Record<string, string>)[f.source]).toBeTruthy();
      seen.add(`${f.key}.${f.outcome}`);
    }
    // Every outcome written in the messages is one the rules can actually produce (no stale texts).
    const written = Object.entries(ts.factor as Record<string, Record<string, string>>).flatMap(([k, v]) => Object.keys(v).filter((o) => o !== "title").map((o) => `${k}.${o}`));
    expect(written.filter((w) => !seen.has(w))).toEqual([]);
    for (const l of ["holders", "creation", "market", "pairs", "devnetMarket", "programOwned", "general", "creator", "lp", "ozran"]) expect((ts.limit as Record<string, string>)[l], l).toBeTruthy();
  });
});

describe("Trust Score: OZRAN launchpad factors", () => {
  it("tokens that never used OZRAN get unavailable OZRAN factors and lose nothing", () => {
    for (const ozran of [undefined, null, oz()]) {
      const r = trustScore(clean({ ozran }));
      expect(r.score).toBe(100);
      for (const k of ["ozranLp", "vestingLocks", "creatorHistory"]) expect(r.factors.find((f) => f.key === k)).toMatchObject({ impact: 0, status: "unavailable" });
    }
  });

  it("curve LP: on the curve and burned are verified at 0; a short burn, an expired lock and a withdrawal cost points", () => {
    const lp = (curve: Oz["curve"]) => factor(clean({ ozran: oz({ curve }) }), "ozranLp");
    expect(lp({ ...migrated()!, phase: "ACTIVE" })).toMatchObject({ outcome: "onCurve", impact: 0, status: "verified", source: "ozran-launchpad" });
    expect(lp(migrated({ lpBurnedPct: 95 }))).toMatchObject({ outcome: "burned", impact: 0, status: "verified" });
    expect(lp(migrated({ lpBurnedPct: 94.9 }))).toMatchObject({ outcome: "notBurned", impact: -5 });
    expect(lp(migrated({ lpMode: "lock", lpLockedPct: 99.9, lpUnlockAt: NOW + 2 * 86_400 }))).toMatchObject({ outcome: "locked", value: 2, impact: 0, status: "verified" });
    expect(lp(migrated({ lpMode: "lock", lpLockedPct: 99.9, lpUnlockAt: NOW }))).toMatchObject({ outcome: "unlockable", impact: -5 });
    expect(lp(migrated({ lpMode: "lock", lpWithdrawn: true }))).toMatchObject({ outcome: "withdrawn", impact: -10 });
  });

  it("a lock is not claimed without an on-chain read: unreadable LP is unavailable, and an empty vault is not 'locked'", () => {
    const lp = (curve: Oz["curve"]) => factor(clean({ ozran: oz({ curve }) }), "ozranLp");
    expect(lp(migrated({ lpBurnedPct: null }))).toMatchObject({ outcome: "unreadable", impact: 0, status: "unavailable" });
    expect(lp(migrated({ lpMode: "lock", lpLockedPct: null, lpUnlockAt: NOW + 86_400 }))).toMatchObject({ outcome: "unreadable", status: "unavailable" });
    expect(lp(migrated({ lpMode: "lock", lpLockedPct: 0, lpUnlockAt: NOW + 86_400 })).outcome).not.toBe("locked");
  });

  it("LP held by a live OZRAN lock is not also penalised as 'not burned'", () => {
    const locked = oz({ curve: migrated({ lpMode: "lock", lpBurnedPct: 0, lpLockedPct: 99.9, lpUnlockAt: NOW + 86_400 }) });
    expect(factor(clean({ ozran: locked, lp: { pools: 1, burnedPct: 0 } }), "lpBurn")).toMatchObject({ outcome: "lockedOzran", impact: 0 });
    const expired = oz({ curve: migrated({ lpMode: "lock", lpBurnedPct: 0, lpLockedPct: 99.9, lpUnlockAt: NOW - 1 }) });
    expect(factor(clean({ ozran: expired, lp: { pools: 1, burnedPct: 0 } }), "lpBurn")).toMatchObject({ outcome: "notBurned", impact: -5 });
  });

  it("vesting: declared team/investor shares without a lock cost 10, partly locked 5, covered 0", () => {
    const v = (vesting: Oz["vesting"]) => factor(clean({ ozran: oz({ vesting }) }), "vestingLocks");
    expect(v({ hasDeclaration: true, statuses: ["covered", "none"], totalLockedPct: 10 })).toMatchObject({ outcome: "notLocked", impact: -10 });
    expect(v({ hasDeclaration: true, statuses: ["partial"], totalLockedPct: 5 })).toMatchObject({ outcome: "partial", impact: -5 });
    expect(v({ hasDeclaration: true, statuses: ["covered", "notExpected"], totalLockedPct: 20 })).toMatchObject({ outcome: "covered", impact: 0, value: 20, status: "verified" });
    expect(v({ hasDeclaration: false, statuses: [], totalLockedPct: 0 })).toMatchObject({ outcome: "noDeclaration", impact: 0, status: "unavailable" });
    expect(v({ hasDeclaration: false, statuses: ["notExpected"], totalLockedPct: 4 })).toMatchObject({ outcome: "undeclared", impact: 0 });
  });

  it("creator history: only OZRAN facts, worst finding wins, and no history is neutral (never a bonus)", () => {
    const c = (creator: Oz["creator"]) => factor(clean({ ozran: oz({ creator }) }), "creatorHistory");
    expect(c(creatorRec({ suspended: 1, creatorSoldPct: 95 }))).toMatchObject({ outcome: "suspended", impact: -15, source: "ozran-platform" });
    expect(c(creatorRec({ creatorSoldPct: 80 }))).toMatchObject({ outcome: "soldOwn", impact: -10 });
    expect(c(creatorRec({ creatorSoldPct: 79.9 }))).toMatchObject({ outcome: "clean", impact: 0 });
    expect(c(creatorRec({ lpWithdrawn: 2 }))).toMatchObject({ outcome: "lpWithdrawn", impact: -5 });
    expect(c(creatorRec({ history: "none", launches: 0 }))).toMatchObject({ outcome: "none", impact: 0, status: "verified" });
    expect(trustScore(clean({ ozran: oz({ creator: creatorRec({ history: "established", launches: 9 }) }) })).score).toBe(100);
  });
});

// ---- analyzeToken + GET /api/trust/[address], with the token scanner and RPC mocked (no network) ----

const rpcCalls = vi.hoisted(() => [] as string[]);
const scan = vi.hoisted(() => ({ fn: null as null | ((mint: string, network: string) => Promise<unknown>) }));
vi.mock("@/lib/server/rpc", () => ({
  rpc: vi.fn(async (_n: string, method: string) => {
    rpcCalls.push(method);
    if (method === "getTransaction") return { transaction: { message: { accountKeys: [{ pubkey: "Creator1111111111111111111111111111111111111", signer: true }] } } };
    if (method === "getMultipleAccounts") return { value: [null] };
    throw new Error(`unexpected ${method}`);
  }),
}));
const ozranLoader = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock("@/lib/server/trust-ozran", () => ({
  loadOzranFacts: vi.fn(async (...args: unknown[]) => { ozranLoader.calls.push(args); return null; }),
}));
vi.mock("@/lib/solana/scan-token", () => {
  class NotAMintError extends Error {}
  return { NotAMintError, scanToken: vi.fn((m: string, n: string) => scan.fn!(m, n)) };
});

const MINT = "So11111111111111111111111111111111111111112";
const baseScan = (over: Record<string, unknown> = {}) => ({
  network: "devnet", mint: MINT, program: "SPL_TOKEN", decimals: 9, supply: "1000000000", mintAuthority: null, freezeAuthority: null,
  metadata: { source: "metaplex", name: "Test", symbol: "TST", isMutable: false }, extensions: [],
  creation: { signature: "sig1", blockTime: NOW - 10 * 86_400, exact: true },
  holders: [{ address: "a1", owner: "Creator1111111111111111111111111111111111111", amount: "60000000", percent: 6, ownerIsProgram: false }],
  top10Percent: 6, market: null, pairs: [], indicators: [], summary: { warnings: 0, cautions: 0, unknowns: 0 },
  limitations: ["devnetMarket", "programOwned", "general"], scannedAt: "", ...over,
});

describe("analyzeToken", async () => {
  const { analyzeToken } = await import("@/lib/trust/analyze");
  beforeEach(() => { rpcCalls.length = 0; });

  it("adds the creator from the exact first transaction and scores the creator holding", async () => {
    scan.fn = async () => baseScan();
    const r = await analyzeToken(MINT, "devnet", NOW);
    expect(r.creator).toBe("Creator1111111111111111111111111111111111111");
    expect(r.factors.find((f) => f.key === "creatorHolding")).toMatchObject({ value: 6, impact: -5 });
    expect(r.complete).toBe(false); // devnet: no liquidity data
    expect(r.missing).toEqual(["liquidity"]);
    expect(r.fetchedAt).toBe(new Date(NOW * 1000).toISOString());
    expect(rpcCalls).toEqual(["getTransaction"]); // devnet: no pool reads
  });

  it("holders that could not be read become an unavailable critical factor, not an empty (safe-looking) list", async () => {
    scan.fn = async () => baseScan({ holders: [], top10Percent: null, limitations: ["holders", "devnetMarket"] });
    const r = await analyzeToken(MINT, "devnet", NOW);
    expect(r.factors.find((f) => f.key === "topHolders")).toMatchObject({ status: "unavailable", impact: 0 });
    expect(r.missing).toContain("topHolders");
    expect(r.limitations).toContain("holders");
  });

  it("a creation that is not exact gives no creator and no getTransaction call", async () => {
    scan.fn = async () => baseScan({ creation: { signature: "s", blockTime: NOW, exact: false } });
    const r = await analyzeToken(MINT, "devnet", NOW);
    expect(r.creator).toBeNull();
    expect(rpcCalls).toEqual([]);
    expect(r.factors.find((f) => f.key === "creatorHolding")?.status).toBe("unavailable");
  });

  it("mainnet: pools not owned by Raydium CPMM give no LP claim", async () => {
    scan.fn = async () => baseScan({
      network: "mainnet", limitations: ["programOwned", "general"],
      market: { liquidity: 80_000, marketCap: 1_000_000, holders: 2_000, buys24h: 40, sells24h: 30, organicScore: 50, priceUsd: 1, fdv: 1_000_000, volume24h: 5_000 },
      pairs: [{ dex: "orca", pairAddress: "Pair111111111111111111111111111111111111111", liquidityUsd: 80_000, priceUsd: 1, url: "https://dexscreener.com/solana/x" }],
    });
    const r = await analyzeToken(MINT, "mainnet", NOW);
    expect(r.lp).toBeNull();
    expect(r.factors.find((f) => f.key === "lpBurn")).toMatchObject({ status: "unavailable", impact: 0 });
    expect(r.factors.find((f) => f.key === "liquidity")).toMatchObject({ value: 80_000, impact: -5, status: "estimated" });
    expect(r.complete).toBe(true);
    expect(rpcCalls).toEqual(["getTransaction", "getMultipleAccounts"]);
  });

  it("uses the injected OZRAN loader with the exact creator, and a failing loader is a limitation", async () => {
    scan.fn = async () => baseScan();
    const facts = { curve: { phase: "MIGRATED", lpMode: "burn" as const, lpWithdrawn: false, lpUnlockAt: null, lpBurnedPct: 99.9, lpLockedPct: 0 }, vesting: null, creator: null };
    const seen: unknown[] = [];
    const r = await analyzeToken(MINT, "devnet", NOW, { ozran: async (...a) => { seen.push(a); return facts; } });
    expect(seen).toEqual([[MINT, "devnet", "Creator1111111111111111111111111111111111111", NOW]]);
    expect(r.ozran).toEqual(facts);
    expect(r.factors.find((f) => f.key === "ozranLp")).toMatchObject({ outcome: "burned", status: "verified" });
    const bad = await analyzeToken(MINT, "devnet", NOW, { ozran: async () => { throw new Error("db down"); } });
    expect(bad.limitations).toContain("ozran");
    expect(bad.factors.find((f) => f.key === "ozranLp")).toMatchObject({ status: "unavailable", impact: 0 });
  });

  it("a failing extra read is reported as a limitation, not as a failed report", async () => {
    scan.fn = async () => baseScan();
    const { rpc } = await import("@/lib/server/rpc");
    vi.mocked(rpc).mockRejectedValueOnce(new Error("rpc down"));
    const r = await analyzeToken(MINT, "devnet", NOW);
    expect(r.creator).toBeNull();
    expect(r.limitations).toContain("creator");
  });
});

describe("GET /api/trust/[address]", async () => {
  const { GET } = await import("@/app/api/trust/[address]/route");
  const { __resetRateLimits } = await import("@/lib/server/rate-limit");
  const { __clearCache } = await import("@/lib/market/cache");
  const { NotAMintError } = await import("@/lib/solana/scan-token");
  const { scanToken } = await import("@/lib/solana/scan-token");
  beforeEach(() => { __resetRateLimits(); __clearCache(); vi.mocked(scanToken).mockClear(); scan.fn = async () => baseScan(); });
  const get = (address: string, q = "?network=devnet", ip = "1.2.3.4") =>
    GET(new NextRequest(`https://ozran.example/api/trust/${address}${q}`, { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ address }) });

  it("rejects an invalid address or network with 400 and does not touch the chain", async () => {
    expect((await get("not-a-mint")).status).toBe(400);
    expect((await get("0".repeat(44))).status).toBe(400);
    expect((await get(MINT, "?network=testnet")).status).toBe(400);
    expect(scanToken).not.toHaveBeenCalled();
  });

  it("returns 404 for an address that is not a token mint", async () => {
    scan.fn = async () => { throw new NotAMintError("no"); };
    expect((await get(MINT)).status).toBe(404);
  });

  it("returns the report and serves the second request from the cache", async () => {
    ozranLoader.calls.length = 0;
    const a = await get(MINT);
    expect(ozranLoader.calls.length).toBe(1); // the route loads OZRAN facts
    expect(a.status).toBe(200);
    const body = await a.json();
    expect(body.data ?? body).toMatchObject({ mint: MINT, network: "devnet" });
    expect((await get(MINT, "?network=devnet", "5.6.7.8")).status).toBe(200);
    expect(scanToken).toHaveBeenCalledTimes(1);
  });

  it("rate-limits each client to 10 requests a minute (cache hits included)", async () => {
    for (let i = 0; i < 10; i++) expect((await get(MINT)).status).toBe(200);
    const r = await get(MINT);
    expect(r.status).toBe(429);
    expect((await get(MINT, "?network=devnet", "9.9.9.9")).status).toBe(200);
  });

  it("caps fresh analyses per instance at 60 a minute across clients", async () => {
    const mints: string[] = [];
    const { Keypair } = await import("@solana/web3.js");
    for (let i = 0; i < 61; i++) mints.push(Keypair.generate().publicKey.toBase58());
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await get(mints[i], "?network=devnet", `10.0.${i >> 3}.${i % 8}`)).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});
