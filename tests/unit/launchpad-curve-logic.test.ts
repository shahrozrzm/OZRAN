import { describe, expect, it } from "vitest";
import { MAX_AUTO_MIGRATION_ATTEMPTS, migrationBackoffMinutes, migrationDue, phaseAfterFailure, phaseFor } from "@/lib/launchpad/curve-phase";
import { bucketFor, candles, curvePositions, firstBlockBuyers, priceOf, summarize, topBuyerShare, type TradeRow } from "@/lib/launchpad/curve-analytics";
import { paginate, rank, RANKING_CRITERIA, type RankItem } from "@/lib/launchpad/ranking";
import { reputation, type RepCurve } from "@/lib/launchpad/reputation";

const SOL = 1_000_000_000n;

describe("curve phase", () => {
  it("follows the chain for trading and migrated", () => {
    expect(phaseFor("trading", null)).toBe("ACTIVE");
    expect(phaseFor("migrated", "MANUAL_INTERVENTION")).toBe("MIGRATED");
  });
  it("keeps migration bookkeeping while graduated", () => {
    expect(phaseFor("graduated", "ACTIVE")).toBe("THRESHOLD_REACHED");
    expect(phaseFor("graduated", null)).toBe("THRESHOLD_REACHED");
    for (const p of ["MIGRATION_PENDING", "MIGRATION_FAILED", "MANUAL_INTERVENTION"] as const) expect(phaseFor("graduated", p)).toBe(p);
  });
  it("backs off exponentially, capped at an hour", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10].map(migrationBackoffMinutes)).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
  });
  it("hands over to a person after the last automatic attempt", () => {
    expect(phaseAfterFailure(1)).toBe("MIGRATION_FAILED");
    expect(phaseAfterFailure(MAX_AUTO_MIGRATION_ATTEMPTS)).toBe("MANUAL_INTERVENTION");
  });
  it("is due only in a waiting phase, under the attempt cap and after the backoff", () => {
    const now = new Date("2026-12-12T12:00:00Z");
    const later = new Date(now.getTime() + 60_000);
    expect(migrationDue({ phase: "THRESHOLD_REACHED", migrationAttempts: 0, nextMigrationAt: null }, now)).toBe(true);
    expect(migrationDue({ phase: "MIGRATION_FAILED", migrationAttempts: 2, nextMigrationAt: later }, now)).toBe(false);
    expect(migrationDue({ phase: "MIGRATION_FAILED", migrationAttempts: 2, nextMigrationAt: now }, now)).toBe(true);
    expect(migrationDue({ phase: "MIGRATION_FAILED", migrationAttempts: MAX_AUTO_MIGRATION_ATTEMPTS, nextMigrationAt: null }, now)).toBe(false);
    expect(migrationDue({ phase: "ACTIVE", migrationAttempts: 0, nextMigrationAt: null }, now)).toBe(false);
    expect(migrationDue({ phase: "MANUAL_INTERVENTION", migrationAttempts: 0, nextMigrationAt: null }, now)).toBe(false);
    expect(migrationDue({ phase: "MIGRATED", migrationAttempts: 0, nextMigrationAt: null }, now)).toBe(false);
  });
});

const trade = (o: Partial<TradeRow> & { ts: number }): TradeRow => ({
  isBuy: true, solAmount: SOL / 10n, tokenAmount: 1_000_000n, trader: "A", vs: 30n * SOL, vt: 1_000_000_000_000_000n,
  platformFee: 1_000_000n, creatorFee: 0n, realSol: 0n, ...o,
});

describe("curve analytics", () => {
  it("prices from the reserves after the trade", () => {
    // 30 SOL / 1e9 tokens (6 decimals) = 3e-8 SOL per token
    expect(priceOf(30n * SOL, 1_000_000_000_000_000n, 6)).toBeCloseTo(3e-8, 15);
    expect(priceOf(1n, 0n, 6)).toBe(0);
  });
  it("builds OHLC candles that open at the previous close", () => {
    const t = [
      trade({ ts: 0, vs: 30n * SOL }),
      trade({ ts: 30, vs: 33n * SOL }),
      trade({ ts: 70, vs: 31n * SOL, isBuy: false }),
    ];
    const c = candles(t, 60, 6, 2.9e-8);
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ t: 0, buys: 2, sells: 0 });
    expect(c[0].o).toBeCloseTo(2.9e-8, 15);
    expect(c[0].h).toBeCloseTo(3.3e-8, 15);
    expect(c[0].c).toBeCloseTo(3.3e-8, 15);
    expect(c[0].v).toBeCloseTo(0.2, 9);
    expect(c[1].o).toBeCloseTo(3.3e-8, 15);
    expect(c[1].l).toBeCloseTo(3.1e-8, 15);
    expect(c[1].sells).toBe(1);
  });
  it("picks a bucket that keeps about 120 candles at most", () => {
    expect(bucketFor(3600)).toBe(60);
    expect(bucketFor(86_400)).toBe(900);
    expect(bucketFor(365 * 86_400)).toBe(86_400);
  });
  it("summarizes a window, including price change from before it", () => {
    const now = 100_000;
    const t = [
      trade({ ts: now - 90_000, trader: "A", vs: 30n * SOL }),
      trade({ ts: now - 100, trader: "B", vs: 33n * SOL }),
      trade({ ts: now - 50, trader: "C", isBuy: false, vs: 31n * SOL, solAmount: SOL / 20n }),
    ];
    const s = summarize(t, 6, now, "24h");
    expect(s).toMatchObject({ trades: 2, buys: 1, sells: 1, traders: 2, buyers: 1, sellers: 1 });
    expect(s.volumeSol).toBeCloseTo(0.15, 9);
    expect(s.netFlowSol).toBeCloseTo(0.05, 9);
    expect(s.priceChangePct).toBeCloseTo((31 / 30 - 1) * 100, 6);
    expect(summarize([], 6, now, "1h")).toMatchObject({ trades: 0, priceChangePct: null, firstTs: null });
  });
  it("estimates positions from curve trades and the top-buyer share", () => {
    const t = [
      trade({ ts: 1, trader: "A", tokenAmount: 600n }),
      trade({ ts: 2, trader: "B", tokenAmount: 400n }),
      trade({ ts: 3, trader: "A", tokenAmount: 200n, isBuy: false }),
      trade({ ts: 4, trader: "C", tokenAmount: 100n, isBuy: false }),
    ];
    const pos = curvePositions(t);
    expect(pos.map((p) => [p.trader, p.net])).toEqual([["A", 400n], ["B", 400n], ["C", 0n]]);
    expect(topBuyerShare(t, 1)).toBe(50);
    expect(topBuyerShare([], 10)).toBeNull();
  });
  it("counts buyers in the first slot", () => {
    const t = [
      { ...trade({ ts: 1, trader: "A" }), slot: 10n },
      { ...trade({ ts: 1, trader: "B" }), slot: 10n },
      { ...trade({ ts: 1, trader: "B" }), slot: 10n },
      { ...trade({ ts: 2, trader: "C" }), slot: 11n },
    ];
    expect(firstBlockBuyers(t)).toBe(2);
    expect(firstBlockBuyers([{ ...trade({ ts: 1 }), slot: null }])).toBeNull();
  });
});

const item = (o: Partial<RankItem> & { address: string }): RankItem => ({
  mint: `m${o.address}`, name: null, symbol: null, imageUrl: null, creator: "C", phase: "ACTIVE", progressBps: 0, createdAt: 0,
  migratedAt: null, lpMode: "burn", volumeSol: 0, trades: 0, traders: 0, projectStatus: null, protectionActive: false, ...o,
});

describe("ranking", () => {
  const items = [
    item({ address: "a", volumeSol: 5, trades: 3, traders: 2, createdAt: 10, progressBps: 9000 }),
    item({ address: "b", volumeSol: 5, trades: 4, traders: 3, createdAt: 20, progressBps: 100, name: "Moon Dog", projectStatus: "APPROVED" }),
    item({ address: "c", createdAt: 30 }),
    item({ address: "d", phase: "MIGRATED", migratedAt: 50, volumeSol: 99, trades: 9, traders: 9, lpMode: "lock" }),
  ];
  it("sorts by the published criteria with stable ties", () => {
    expect(rank(items, "trending").map((i) => i.address)).toEqual(["b", "a"]);
    expect(rank(items, "new").map((i) => i.address)).toEqual(["c", "b", "a"]);
    expect(rank(items, "graduating").map((i) => i.address)).toEqual(["a", "b", "c"]);
    expect(rank(items, "graduated").map((i) => i.address)).toEqual(["d"]);
    expect(rank(items, "traders").map((i) => i.address)).toEqual(["d", "b", "a"]);
    expect(Object.keys(RANKING_CRITERIA)).toEqual(["trending", "new", "graduating", "graduated", "traders"]);
  });
  it("filters by search, LP mode and review status without changing order", () => {
    expect(rank(items, "new", { q: "moon" }).map((i) => i.address)).toEqual(["b"]);
    expect(rank(items, "traders", { lpMode: "lock" }).map((i) => i.address)).toEqual(["d"]);
    expect(rank(items, "new", { reviewedOnly: true }).map((i) => i.address)).toEqual(["b"]);
    expect(rank(items, "new", { protectedOnly: true })).toEqual([]);
  });
  it("paginates with clamped page and size", () => {
    const xs = Array.from({ length: 45 }, (_, i) => i);
    expect(paginate(xs, 3, 20)).toMatchObject({ page: 3, pages: 3, total: 45, items: [40, 41, 42, 43, 44] });
    expect(paginate(xs, 99, 500)).toMatchObject({ page: 1, pages: 1, pageSize: 50 });
    expect(paginate([], 0, 0)).toMatchObject({ page: 1, pages: 1, pageSize: 20, items: [] });
  });
});

const curve = (o: Partial<RepCurve> = {}): RepCurve => ({
  phase: "ACTIVE", lpMode: "burn", lpWithdrawn: false, lpUnlockAt: null, createdAt: 100, creatorBought: 0n, creatorSold: 0n, curveSupply: 1000n, ...o,
});

describe("creator reputation", () => {
  it("states no history and gives no score for an unknown wallet", () => {
    const r = reputation({ curves: [], projects: [], locks: [], nowSec: 0 });
    expect(r.history).toBe("none");
    expect(r.firstSeen).toBeNull();
    expect(r.signals).toEqual([{ key: "launches", tone: "neutral", value: 0, source: "chain" }]);
    expect(r).not.toHaveProperty("score");
    expect(r.gaps.length).toBeGreaterThan(0);
  });
  it("reports chain facts with their tone and source", () => {
    const r = reputation({
      curves: [
        curve({ phase: "MIGRATED", createdAt: 50 }),
        curve({ phase: "MIGRATED", lpMode: "lock", lpUnlockAt: 2000 }),
        curve({ phase: "MIGRATED", lpMode: "lock", lpUnlockAt: 500, lpWithdrawn: true, creatorBought: 100n, creatorSold: 90n }),
      ],
      projects: [{ status: "APPROVED" }, { status: "SUSPENDED" }],
      locks: [{ category: "team", total: 1n, claimed: 0n, endAt: 5000 }],
      nowSec: 1000,
    });
    const by = Object.fromEntries(r.signals.map((s) => [s.key, s]));
    expect(r.history).toBe("established");
    expect(r.firstSeen).toBe(50);
    expect(by.migrated.value).toBe("3/3");
    expect(by.lpBurned.value).toBe(1);
    expect(by.lpLocked.value).toBe(1);
    expect(by.lpWithdrawn.tone).toBe("caution");
    expect(by.creatorSold).toMatchObject({ tone: "negative", value: 90 });
    expect(by.vestingLocks.value).toBe(1);
    expect(by.projectsSuspended).toMatchObject({ tone: "negative", source: "platform" });
    expect(by.projectsListed.source).toBe("platform");
  });
  it("calls a short record limited", () => {
    expect(reputation({ curves: [curve({ phase: "MIGRATED" })], projects: [], locks: [], nowSec: 0 }).history).toBe("limited");
  });
});

import { categoryOf, compareVesting } from "@/lib/launchpad/vesting-check";
import { SELL_PRESETS_BPS, sellPreset } from "@/lib/trade/amount-presets";

describe("vesting verification (declared vs on chain)", () => {
  it("maps declared labels to lock categories in several languages", () => {
    expect(categoryOf("Team & advisors")).toBe("team");
    expect(categoryOf("تیم")).toBe("team");
    expect(categoryOf("Seed round")).toBe("investor");
    expect(categoryOf("Ecosystem treasury")).toBe("treasury");
    expect(categoryOf("Liquidity pool")).toBe("liquidity");
    expect(categoryOf("Public sale")).toBe("other");
  });
  it("counts only unexpired locks of the same category", () => {
    const supply = 1_000_000n, now = 1000;
    const r = compareVesting(
      [{ label: "Team", percent: 15 }, { label: "Investors", percent: 10 }, { label: "Public sale", percent: 60 }, { label: "Treasury", percent: 15 }],
      [
        { category: "team", total: 150_000n, claimed: 0n, endAt: 5000 },
        { category: "investor", total: 100_000n, claimed: 60_000n, endAt: 5000 },
        { category: "liquidity", total: 50_000n, claimed: 0n, endAt: 5000 },
        { category: "treasury", total: 150_000n, claimed: 0n, endAt: 900 },
      ],
      supply, now,
    );
    const by = Object.fromEntries(r.rows.map((x) => [x.category, x]));
    expect(by.team).toMatchObject({ declaredPct: 15, lockedPct: 15, status: "covered" });
    expect(by.investor).toMatchObject({ lockedPct: 4, status: "partial" });
    expect(by.treasury).toMatchObject({ lockedPct: 0, status: "none" });
    expect(by.other.status).toBe("notExpected");
    expect(by.liquidity).toMatchObject({ declaredPct: 0, lockedPct: 5 });
    expect(r.totalLockedPct).toBe(24);
    expect(r.hasDeclaration).toBe(true);
  });
  it("reports no declaration without inventing one", () => {
    const r = compareVesting(null, [], 0n, 0);
    expect(r).toEqual({ rows: [], hasDeclaration: false, totalLockedPct: 0 });
  });
});

describe("curve sell presets", () => {
  it("offers 25/50/75/100% and never exceeds the balance", () => {
    expect([...SELL_PRESETS_BPS]).toEqual([2500, 5000, 7500, 10000]);
    expect(SELL_PRESETS_BPS.map((b) => sellPreset(1_001n, b))).toEqual([250n, 500n, 750n, 1_001n]);
    expect(sellPreset(0n, 10_000)).toBe(0n);
  });
});
