import "server-only";
import { db } from "./db";
import { rpc } from "./rpc";
import { creatorProfile, liquidityReport } from "./curve-views";
import { compareVesting } from "@/lib/launchpad/vesting-check";
import type { NetworkId } from "@/lib/env";
import type { OzranFacts } from "@/lib/trust/score";

/**
 * OZRAN launchpad facts for the Trust Score. Everything here comes from the OZRAN program's indexed accounts (and,
 * for LP, a fresh on-chain read of the pool) or from OZRAN's own project records; nothing is estimated. A token that
 * never touched OZRAN gets nulls, which the score reports as "unavailable" with no points either way.
 */
export async function loadOzranFacts(mint: string, network: NetworkId, creatorGuess: string | null, nowSec: number): Promise<OzranFacts | null> {
  const [curve, locks, project, token] = await Promise.all([
    db.bondingCurve.findUnique({ where: { mint_network: { mint, network } } }),
    db.tokenLockRecord.findMany({ where: { network, mint }, take: 200 }),
    db.project.findFirst({ where: { tokenMint: mint, network, status: "APPROVED" }, select: { tokenomics: true } }),
    db.token.findUnique({ where: { mint_network: { mint, network } }, select: { id: true } }),
  ]);

  let curveFacts: OzranFacts["curve"] = null;
  if (curve) {
    let lpBurnedPct: number | null = null;
    let lpLockedPct: number | null = null;
    if (curve.phase === "MIGRATED") {
      const liq = await liquidityReport(network, mint).catch(() => null);
      const pool = liq?.pools.find((p) => p.fromOzranCurve);
      if (pool) { lpBurnedPct = pool.lpBurnedPct; lpLockedPct = pool.lpOzranLockedPct; }
    }
    curveFacts = {
      phase: curve.phase, lpMode: curve.lpMode === "lock" ? "lock" : "burn", lpWithdrawn: curve.lpWithdrawn,
      lpUnlockAt: curve.lpUnlockAt ? Math.floor(curve.lpUnlockAt.getTime() / 1000) : null, lpBurnedPct, lpLockedPct,
    };
  }

  const declared = (project?.tokenomics as { label: string; percent: number }[] | null) ?? null;
  let vesting: OzranFacts["vesting"] = null;
  if (declared?.length || locks.length) {
    const supply = await rpc<{ value: { amount: string } }>(network, "getTokenSupply", [mint]);
    const cmp = compareVesting(declared, locks.map((l) => ({ category: l.category, total: BigInt(l.total.toString()), claimed: BigInt(l.claimed.toString()), endAt: Math.floor(l.endAt.getTime() / 1000) })), BigInt(supply.value.amount), nowSec);
    vesting = { hasDeclaration: cmp.hasDeclaration, statuses: cmp.rows.map((r) => r.status), totalLockedPct: cmp.totalLockedPct };
  }

  // The curve's creator is exact (it signed the create instruction); otherwise the mint's first fee payer.
  const wallet = curve?.creator ?? creatorGuess;
  let creator: OzranFacts["creator"] = null;
  if (wallet) {
    const p = await creatorProfile(network, wallet);
    const num = (k: string) => Number(p.signals.find((s) => s.key === k)?.value ?? 0);
    const sold = p.signals.find((s) => s.key === "creatorSold");
    creator = { wallet, history: p.history, launches: num("launches"), suspended: num("projectsSuspended"), lpWithdrawn: num("lpWithdrawn"), creatorSoldPct: sold ? Number(sold.value) : null };
  }
  return { made: !!token, curve: curveFacts, vesting, creator };
}
