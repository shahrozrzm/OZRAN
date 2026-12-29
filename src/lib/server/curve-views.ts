import "server-only";
/**
 * Read models for the curve pages and APIs. Everything here is derived from indexed chain data (BondingCurve,
 * CurveTrade, TokenLockRecord) plus live reads; nothing is estimated without saying so.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { db } from "./db";
import { rpc } from "./rpc";
import { allowedTreasuries, isFeeTreasury } from "./fees";
import { cached } from "@/lib/market/cache";
import { rpcUrlFor, type NetworkId } from "@/lib/env";
import { CPMM, findSolPools, lpStatus } from "@/lib/solana/cpmm";
import { curveSolVaultPda, graduationProgressBps } from "@/lib/launchpad/curve";
import { reputation } from "@/lib/launchpad/reputation";
import type { RankItem } from "@/lib/launchpad/ranking";
import type { CurvePhase } from "@/lib/launchpad/curve-phase";
import type { TradeRow } from "@/lib/launchpad/curve-analytics";

type CurveRow = NonNullable<Awaited<ReturnType<typeof db.bondingCurve.findUnique>>>;
const big = (d: { toString(): string } | null | undefined) => (d == null ? null : d.toString());

/** Whether the curve's platform fee goes to an OZRAN treasury (from the deploy-time treasury lock). */
export function isOzranTreasury(address: string) {
  const list = allowedTreasuries();
  return list.length > 0 && list.includes(address);
}

/**
 * Whether a curve may appear in OZRAN's lists (ranking, search, sponsored). A curve whose creator set a platform
 * treasury that is not OZRAN's still exists on chain and its own page stays open with a warning, but OZRAN does not
 * promote it (owner decision on LP-2, 2026-12-12). With no treasury configured (local development) nothing is hidden.
 */
export function isListable(platformTreasury: string, list: string[] = allowedTreasuries()) {
  return isFeeTreasury(platformTreasury, list);
}

export function curveJson(r: CurveRow) {
  const p = r.protection as Record<string, string | boolean>;
  return {
    address: r.address, network: r.network, mint: r.mint, creator: r.creator, platformTreasury: r.platformTreasury, ozranTreasury: isOzranTreasury(r.platformTreasury),
    projectId: r.projectId, tokenName: r.tokenName, tokenSymbol: r.tokenSymbol, imageUrl: r.imageUrl, decimals: r.decimals, phase: r.phase as CurvePhase,
    virtualSol: big(r.virtualSol), virtualToken: big(r.virtualToken), vs: big(r.vs), vt: big(r.vt), realSol: big(r.realSol), realToken: big(r.realToken),
    curveSupply: big(r.curveSupply), migrationTokens: big(r.migrationTokens), graduationSol: big(r.graduationSol), migrationReserve: big(r.migrationReserve),
    platformFeeBps: r.platformFeeBps, creatorFeeBps: r.creatorFeeBps, protection: p,
    startAt: r.startAt.toISOString(), protectionEndAt: r.protectionEndAt.toISOString(), lpMode: r.lpMode as "burn" | "lock", lpLockSeconds: r.lpLockSeconds,
    buys: r.buys, sells: r.sells, volumeSol: big(r.volumeSol), createdAt: r.createdAtChain.toISOString(), graduatedAt: r.graduatedAt?.toISOString() ?? null,
    migratedAt: r.migratedAt?.toISOString() ?? null, pool: r.pool, lpMint: r.lpMint, lpAmount: big(r.lpAmount), lpUnlockAt: r.lpUnlockAt?.toISOString() ?? null,
    lpWithdrawn: r.lpWithdrawn, poolSol: big(r.poolSol), poolTokens: big(r.poolTokens), burnedTokens: big(r.burnedTokens),
    migrationAttempts: r.migrationAttempts, nextMigrationAt: r.nextMigrationAt?.toISOString() ?? null, lastMigrationError: r.lastMigrationError,
    progressBps: graduationProgressBps(BigInt(r.realSol.toString()), BigInt(r.graduationSol.toString())), indexedAt: r.indexedAt.toISOString(), hidden: r.hidden,
  };
}
export type CurveView = ReturnType<typeof curveJson>;

/** All listable curves of a network with their window stats, for ranking. Cached 30 s. */
export function rankItems(network: NetworkId, windowSec: number) {
  return cached(`curves:rank:${network}:${windowSec}`, 30_000, async (): Promise<RankItem[]> => {
    const since = new Date(Date.now() - windowSec * 1000);
    const [curves, vol, traders] = await Promise.all([
      db.bondingCurve.findMany({ where: { network, hidden: false }, include: { project: { select: { status: true } } }, take: 2000 }),
      db.curveTrade.groupBy({ by: ["curveId"], where: { ts: { gte: since }, curve: { network } }, _sum: { solAmount: true }, _count: { _all: true } }),
      db.curveTrade.groupBy({ by: ["curveId", "trader"], where: { ts: { gte: since }, curve: { network } } }),
    ]);
    const v = new Map(vol.map((x) => [x.curveId, x]));
    const t = new Map<string, number>();
    for (const x of traders) t.set(x.curveId, (t.get(x.curveId) ?? 0) + 1);
    const now = Date.now();
    const treasuries = allowedTreasuries();
    return curves.filter((c) => isListable(c.platformTreasury, treasuries)).map((c) => ({
      address: c.address, mint: c.mint, name: c.tokenName, symbol: c.tokenSymbol, imageUrl: c.imageUrl, creator: c.creator, phase: c.phase as CurvePhase,
      progressBps: graduationProgressBps(BigInt(c.realSol.toString()), BigInt(c.graduationSol.toString())),
      createdAt: c.createdAtChain.getTime(), migratedAt: c.migratedAt?.getTime() ?? null, lpMode: c.lpMode as "burn" | "lock",
      volumeSol: Number(v.get(c.id)?._sum.solAmount ?? 0) / 1e9, trades: v.get(c.id)?._count._all ?? 0, traders: t.get(c.id) ?? 0,
      projectStatus: c.project?.status ?? null, protectionActive: c.protectionEndAt.getTime() > now,
    }));
  });
}

/** Active sponsored placements, always shown apart from the ranked lists and labelled "Sponsored". */
export async function sponsored(network: NetworkId) {
  const now = new Date();
  const rows = await db.sponsoredPlacement.findMany({ where: { network, targetType: "curve", startsAt: { lte: now }, endsAt: { gt: now } }, take: 3 });
  if (!rows.length) return [];
  const curves = await db.bondingCurve.findMany({ where: { network, address: { in: rows.map((r) => r.targetId) }, hidden: false } });
  return curves.filter((c) => isListable(c.platformTreasury)).map((c) => ({ ...curveJson(c), sponsored: true as const }));
}

export function tradeRows(rows: { ts: Date; isBuy: boolean; solAmount: unknown; tokenAmount: unknown; trader: string; vs: unknown; vt: unknown; platformFee: unknown; creatorFee: unknown; realSol: unknown }[]): TradeRow[] {
  const b = (x: unknown) => BigInt(String(x));
  return rows.map((r) => ({ ts: Math.floor(r.ts.getTime() / 1000), isBuy: r.isBuy, solAmount: b(r.solAmount), tokenAmount: b(r.tokenAmount), trader: r.trader, vs: b(r.vs), vt: b(r.vt), platformFee: b(r.platformFee), creatorFee: b(r.creatorFee), realSol: b(r.realSol) }));
}

/** Largest token accounts with their owners (on chain). Program-owned owners (pool vaults, curve vaults, locks) are flagged. */
export function largestHolders(network: NetworkId, mint: string) {
  return cached(`curves:holders:${network}:${mint}`, 60_000, async () => {
    const [largest, supply] = await Promise.all([
      rpc<{ value: { address: string; amount: string }[] }>(network, "getTokenLargestAccounts", [mint, { commitment: "confirmed" }]),
      rpc<{ value: { amount: string } }>(network, "getTokenSupply", [mint]),
    ]);
    const total = BigInt(supply.value.amount);
    const accs = await rpc<{ value: ({ data: { parsed?: { info?: { owner?: string } } } } | null)[] }>(network, "getMultipleAccounts", [largest.value.map((a) => a.address), { encoding: "jsonParsed" }]);
    const owners = accs.value.map((a) => a?.data.parsed?.info?.owner ?? null);
    const ownerInfo = await rpc<{ value: ({ owner: string } | null)[] }>(network, "getMultipleAccounts", [owners.filter(Boolean), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]).catch(() => ({ value: [] }));
    const ownerProgram = new Map<string, string>();
    owners.filter(Boolean).forEach((o, i) => { const v = ownerInfo.value[i]; if (v) ownerProgram.set(o!, v.owner); });
    return {
      supply: total.toString(),
      holders: largest.value.map((a, i) => {
        const owner = owners[i];
        const prog = owner ? ownerProgram.get(owner) : undefined;
        return { account: a.address, owner, amount: a.amount, percent: total > 0n ? Number((BigInt(a.amount) * 1_000_000n) / total) / 10_000 : 0, ownerIsProgram: !!prog && prog !== "11111111111111111111111111111111" };
      }),
    };
  });
}

/**
 * Liquidity verification for a mint: every Raydium CPMM SOL pool, its reserves, the LP supply and how much of it is
 * burned, how much an OZRAN curve vault still holds under a time lock, and OZRAN locker "liquidity" locks. LP held
 * anywhere else (another locker, a wallet) is reported as such and never shown as locked.
 */
export function liquidityReport(network: NetworkId, mint: string) {
  return cached(`curves:liquidity:${network}:${mint}`, 60_000, async () => {
    const connection = new Connection(rpcUrlFor(network), "confirmed");
    const net = network === "mainnet" ? "mainnet" : "devnet";
    const states = await findSolPools(connection, new PublicKey(mint), net).catch(() => null);
    const curve = await db.bondingCurve.findUnique({ where: { mint_network: { mint, network } } });
    const pools = [];
    for (const s of states ?? []) {
      const lp = await lpStatus(connection, s.pool).catch(() => null);
      let ozranLocked = 0n;
      let unlockAt: string | null = null;
      if (curve?.pool === s.pool.address.toBase58() && curve.lpMode === "lock" && !curve.lpWithdrawn) {
        const vault = curveSolVaultPda(new PublicKey(curve.address));
        const bal = await connection.getParsedTokenAccountsByOwner(vault, { mint: s.pool.lpMint }).catch(() => null);
        ozranLocked = (bal?.value ?? []).reduce((a, x) => a + BigInt((x.account.data.parsed as { info: { tokenAmount: { amount: string } } }).info.tokenAmount.amount), 0n);
        unlockAt = curve.lpUnlockAt?.toISOString() ?? null;
      }
      const issued = s.pool.lpSupply;
      const pct = (x: bigint) => (issued > 0n ? Number((x * 10_000n) / issued) / 100 : 0);
      pools.push({
        pool: s.pool.address.toBase58(), dex: "raydium-cpmm", program: CPMM[net].programId.toBase58(), lpMint: s.pool.lpMint.toBase58(),
        reserveSol: s.reserveSol.toString(), reserveToken: s.reserveToken.toString(),
        lpIssued: issued.toString(), lpBurned: lp?.burned.toString() ?? null, lpBurnedPct: lp ? lp.burnedPct : null,
        lpOzranLocked: ozranLocked.toString(), lpOzranLockedPct: pct(ozranLocked), lpOzranUnlockAt: unlockAt,
        lpElsewherePct: lp ? Math.max(0, Math.round((100 - lp.burnedPct - pct(ozranLocked)) * 100) / 100) : null,
        fromOzranCurve: curve?.pool === s.pool.address.toBase58(),
      });
    }
    const locks = await db.tokenLockRecord.findMany({ where: { network, category: "liquidity", mint: { in: pools.map((p) => p.lpMint) } } });
    return { network, mint, poolsChecked: states !== null, pools, liquidityLocks: locks.map(lockJson) };
  });
}

export function lockJson(l: { address: string; mint: string; funder: string; beneficiary: string; category: string; total: unknown; claimed: unknown; startAt: Date; cliffAt: Date; endAt: Date; tranches: unknown; indexedAt: Date }) {
  return {
    address: l.address, mint: l.mint, funder: l.funder, beneficiary: l.beneficiary, category: l.category, total: String(l.total), claimed: String(l.claimed),
    startAt: l.startAt.toISOString(), cliffAt: l.cliffAt.toISOString(), endAt: l.endAt.toISOString(), tranches: (l.tranches as { ts: number; amount: string }[] | null) ?? [],
    indexedAt: l.indexedAt.toISOString(), verified: true as const,
  };
}

/** Creator profile: facts from the creator's curves, own trades, locks and project records. */
export async function creatorProfile(network: NetworkId, wallet: string) {
  const [curves, locks, wallets] = await Promise.all([
    db.bondingCurve.findMany({ where: { network, creator: wallet }, orderBy: { createdAtChain: "desc" }, take: 100 }),
    db.tokenLockRecord.findMany({ where: { network, funder: wallet }, take: 200 }),
    db.wallet.findMany({ where: { address: wallet }, select: { userId: true } }),
  ]);
  const own = curves.length
    ? await db.curveTrade.groupBy({ by: ["curveId", "isBuy"], where: { trader: wallet, curveId: { in: curves.map((c) => c.id) } }, _sum: { tokenAmount: true } })
    : [];
  const sum = (id: string, buy: boolean) => BigInt(String(own.find((o) => o.curveId === id && o.isBuy === buy)?._sum.tokenAmount ?? 0));
  // Projects of the account that has verified this wallet (only if exactly one account has it).
  const userId = wallets.length === 1 ? wallets[0].userId : null;
  const projects = userId ? await db.project.findMany({ where: { ownerId: userId, network }, select: { id: true, slug: true, name: true, status: true, tokenSymbol: true } }) : [];
  const nowSec = Math.floor(Date.now() / 1000);
  const rep = reputation({
    curves: curves.map((c) => ({
      phase: c.phase, lpMode: c.lpMode as "burn" | "lock", lpWithdrawn: c.lpWithdrawn, lpUnlockAt: c.lpUnlockAt ? Math.floor(c.lpUnlockAt.getTime() / 1000) : null,
      createdAt: Math.floor(c.createdAtChain.getTime() / 1000), creatorBought: sum(c.id, true), creatorSold: sum(c.id, false), curveSupply: BigInt(c.curveSupply.toString()),
    })),
    projects: projects.map((p) => ({ status: p.status })),
    locks: locks.map((l) => ({ category: l.category, total: BigInt(l.total.toString()), claimed: BigInt(l.claimed.toString()), endAt: Math.floor(l.endAt.getTime() / 1000) })),
    nowSec,
  });
  return {
    wallet, network, ...rep,
    curves: curves.filter((c) => !c.hidden).map(curveJson),
    // Only listed projects are linked; rejected or suspended ones count in the signals above but are not shown.
    projects: projects.filter((p) => p.status === "APPROVED").map((p) => ({ slug: p.slug, name: p.name, symbol: p.tokenSymbol })),
    locks: locks.map(lockJson),
  };
}
