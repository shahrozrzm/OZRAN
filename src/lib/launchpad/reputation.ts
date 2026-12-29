/**
 * Creator reputation: facts about a wallet's launches on OZRAN, each with its source. Pure and unit-tested.
 *
 * There is deliberately NO numeric score: a number built from a few launches (or from data OZRAN cannot see, such as
 * launches elsewhere) would look more certain than it is. Instead every signal says what it is based on, and the
 * profile states how much history exists ("none", "limited", "established") and which data is missing.
 */
export type RepCurve = {
  phase: string; lpMode: "burn" | "lock"; lpWithdrawn: boolean; lpUnlockAt: number | null; createdAt: number;
  /** Creator's own curve trades: tokens bought and sold on this curve. */
  creatorBought: bigint; creatorSold: bigint; curveSupply: bigint;
};
export type RepInput = {
  curves: RepCurve[];
  projects: { status: string }[];
  locks: { category: string; total: bigint; claimed: bigint; endAt: number }[];
  nowSec: number;
};
export type Tone = "positive" | "neutral" | "caution" | "negative";
export type Signal = { key: string; tone: Tone; value: string | number; source: "chain" | "platform" };

export function reputation(i: RepInput) {
  const signals: Signal[] = [];
  const launches = i.curves.length;
  const migrated = i.curves.filter((c) => c.phase === "MIGRATED");
  const burned = migrated.filter((c) => c.lpMode === "burn").length;
  const locked = migrated.filter((c) => c.lpMode === "lock");
  const withdrawn = locked.filter((c) => c.lpWithdrawn).length;
  const stillLocked = locked.filter((c) => !c.lpWithdrawn && (c.lpUnlockAt ?? 0) > i.nowSec).length;

  signals.push({ key: "launches", tone: "neutral", value: launches, source: "chain" });
  if (launches) signals.push({ key: "migrated", tone: migrated.length ? "positive" : "neutral", value: `${migrated.length}/${launches}`, source: "chain" });
  if (burned) signals.push({ key: "lpBurned", tone: "positive", value: burned, source: "chain" });
  if (stillLocked) signals.push({ key: "lpLocked", tone: "positive", value: stillLocked, source: "chain" });
  if (withdrawn) signals.push({ key: "lpWithdrawn", tone: "caution", value: withdrawn, source: "chain" });

  // Creator selling on their own curve: share of what they bought that they sold (curve trades only).
  const bought = i.curves.reduce((a, c) => a + c.creatorBought, 0n);
  const sold = i.curves.reduce((a, c) => a + c.creatorSold, 0n);
  if (bought > 0n) {
    const pct = Number((sold * 10_000n) / bought) / 100;
    signals.push({ key: "creatorSold", tone: pct >= 80 ? "negative" : pct >= 30 ? "caution" : "neutral", value: Math.round(pct * 10) / 10, source: "chain" });
  }

  const vesting = i.locks.filter((l) => l.category !== "liquidity");
  if (vesting.length) signals.push({ key: "vestingLocks", tone: "positive", value: vesting.length, source: "chain" });
  const liquidityLocks = i.locks.filter((l) => l.category === "liquidity" && l.endAt > i.nowSec).length;
  if (liquidityLocks) signals.push({ key: "liquidityLocks", tone: "positive", value: liquidityLocks, source: "chain" });

  const approved = i.projects.filter((p) => p.status === "APPROVED").length;
  const rejected = i.projects.filter((p) => p.status === "REJECTED").length;
  const suspended = i.projects.filter((p) => p.status === "SUSPENDED").length;
  if (approved) signals.push({ key: "projectsListed", tone: "neutral", value: approved, source: "platform" });
  if (rejected) signals.push({ key: "projectsRejected", tone: "caution", value: rejected, source: "platform" });
  if (suspended) signals.push({ key: "projectsSuspended", tone: "negative", value: suspended, source: "platform" });

  const history: "none" | "limited" | "established" = launches + i.projects.length === 0 ? "none" : migrated.length >= 3 && launches >= 3 ? "established" : "limited";
  const firstSeen = i.curves.length ? Math.min(...i.curves.map((c) => c.createdAt)) : null;
  return {
    history, signals, firstSeen,
    // Always true for now: OZRAN only sees its own program and project records.
    gaps: ["otherLaunchpads", "transfersOutsideCurve", "offchainIdentity"],
  };
}
