/**
 * Vesting verification: what a project DECLARED (its tokenomics table, self-reported) next to what is actually
 * LOCKED on chain in OZRAN locker accounts for the token. Pure and unit-tested.
 *
 * Declared rows are matched to lock categories by keywords in their label; a row that matches nothing is "other".
 * A declared share counts as covered only by locks of the same category, so "team 15 %" is not covered by a
 * liquidity lock. Locks elsewhere (other lockers, multisigs) are not seen and are never counted.
 */
import type { LockCategory } from "./curve";

const KEYWORDS: [LockCategory, RegExp][] = [
  ["team", /team|founder|dev|advisor|staff|core|تیم|команд|equipo|团队|فريق/i],
  ["investor", /investor|seed|private|strategic|backer|vc|presale|سرمایه|инвест|inversor|投资|مستثمر/i],
  ["treasury", /treasury|reserve|dao|ecosystem|foundation|marketing|خزانه|казн|tesor|金库|خزينة/i],
  ["liquidity", /liquidity|lp|pool|نقدینگی|ликвид|liquidez|流动|سيولة/i],
  ["creator", /creator|owner|سازنده|создател|creador|创建|منشئ/i],
];
/** Categories a project would normally lock; public sale / airdrop / community rows are not expected to be locked. */
const EXPECTED_LOCKED: LockCategory[] = ["team", "investor", "creator", "treasury"];

export function categoryOf(label: string): LockCategory {
  for (const [c, re] of KEYWORDS) if (re.test(label)) return c;
  return "other";
}

export type VestingRow = { category: LockCategory; declaredPct: number; lockedPct: number; locks: number; status: "covered" | "partial" | "none" | "notExpected" };

export function compareVesting(
  declared: { label: string; percent: number }[] | null,
  locks: { category: string; total: bigint; claimed: bigint; endAt: number }[],
  supply: bigint,
  nowSec: number,
) {
  const pct = (x: bigint) => (supply > 0n ? Number((x * 1_000_000n) / supply) / 10_000 : 0);
  const declaredBy = new Map<LockCategory, number>();
  for (const d of declared ?? []) declaredBy.set(categoryOf(d.label), (declaredBy.get(categoryOf(d.label)) ?? 0) + d.percent);
  const lockedBy = new Map<LockCategory, { amount: bigint; n: number }>();
  for (const l of locks) {
    if (l.endAt <= nowSec) continue; // fully vested: nothing left locked
    const c = (l.category as LockCategory) ?? "other";
    const cur = lockedBy.get(c) ?? { amount: 0n, n: 0 };
    lockedBy.set(c, { amount: cur.amount + (l.total - l.claimed), n: cur.n + 1 });
  }
  const cats = new Set<LockCategory>([...declaredBy.keys(), ...lockedBy.keys()]);
  const rows: VestingRow[] = [...cats].map((category) => {
    const declaredPct = Math.round((declaredBy.get(category) ?? 0) * 100) / 100;
    const lockedPct = pct(lockedBy.get(category)?.amount ?? 0n);
    const n = lockedBy.get(category)?.n ?? 0;
    const status: VestingRow["status"] = !EXPECTED_LOCKED.includes(category) && lockedPct === 0 ? "notExpected"
      : declaredPct > 0 && lockedPct + 0.01 >= declaredPct ? "covered" : lockedPct > 0 ? "partial" : declaredPct > 0 ? "none" : "covered";
    return { category, declaredPct, lockedPct, locks: n, status };
  }).sort((a, b) => b.declaredPct - a.declaredPct);
  return { rows, hasDeclaration: !!declared?.length, totalLockedPct: pct(locks.filter((l) => l.endAt > nowSec).reduce((a, l) => a + (l.total - l.claimed), 0n)) };
}
