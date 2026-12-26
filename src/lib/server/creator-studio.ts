import "server-only";
/**
 * Creator Studio: everything a creator launched with OZRAN, for the signed-in user only. Ownership is decided by the
 * user's verified wallets (signed in with SIWS) and by records created under their account; nothing is matched by
 * name or symbol. Creator fees are summed from indexed on-chain trade events (CurveTrade), so they cover trades the
 * indexer has seen, not a balance read from chain.
 */
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { receiptsOf } from "./fee-receipts";
import { knownMints } from "./known-mints";
import { verifiedWallets } from "./tx-center";

export async function creatorStudio(userId: string) {
  const wallets = await verifiedWallets(userId);
  const anyWallet = wallets.length ? wallets : ["-"];
  const [tokens, curves, projects, locks, feesPaid] = await Promise.all([
    db.token.findMany({
      where: { OR: [{ creatorId: userId }, { creatorWallet: { in: anyWallet } }] }, orderBy: { createdAt: "desc" }, take: 100,
      select: { id: true, mint: true, network: true, name: true, symbol: true, decimals: true, creatorWallet: true, createSignature: true, createdAt: true, metadata: { select: { image: true } } },
    }),
    db.bondingCurve.findMany({
      where: { creator: { in: anyWallet } }, orderBy: { createdAtChain: "desc" }, take: 100,
      select: {
        id: true, address: true, network: true, mint: true, tokenName: true, tokenSymbol: true, imageUrl: true, phase: true, realSol: true, graduationSol: true,
        buys: true, sells: true, volumeSol: true, creatorFeeBps: true, platformFeeBps: true, lpMode: true, lpUnlockAt: true, lpWithdrawn: true, pool: true,
        startAt: true, createdAtChain: true, graduatedAt: true, migratedAt: true, lastMigrationError: true, hidden: true,
      },
    }),
    db.project.findMany({ where: { ownerId: userId }, orderBy: { updatedAt: "desc" }, take: 100, select: { id: true, slug: true, name: true, tokenSymbol: true, tokenMint: true, network: true, status: true, updatedAt: true, _count: { select: { launches: true } } } }),
    db.tokenLockRecord.findMany({
      where: { OR: [{ funder: { in: anyWallet } }, { beneficiary: { in: anyWallet } }] }, orderBy: { endAt: "asc" }, take: 100,
      select: { address: true, network: true, mint: true, funder: true, beneficiary: true, category: true, total: true, claimed: true, startAt: true, cliffAt: true, endAt: true },
    }),
    db.feeReceipt.groupBy({ by: ["network"], where: await receiptsOf(userId), _sum: { lamports: true } }),
  ]);

  const fees = curves.length
    ? await db.curveTrade.groupBy({ by: ["curveId"], where: { curveId: { in: curves.map((c) => c.id) } }, _sum: { creatorFee: true, platformFee: true }, _count: true })
    : [];
  const known = await knownMints(locks.map((l) => l.mint));
  const byCurve = new Map(fees.map((f) => [f.curveId, f]));
  const zero = new Prisma.Decimal(0);
  const curveRows = curves.map((c) => {
    const f = byCurve.get(c.id);
    return {
      ...c, creatorFeesLamports: (f?._sum.creatorFee ?? zero).toFixed(0), platformFeesLamports: (f?._sum.platformFee ?? zero).toFixed(0), indexedTrades: f?._count ?? 0,
      progressBps: c.graduationSol.gt(0) ? Math.min(10_000, Number(c.realSol.mul(10_000).div(c.graduationSol).toFixed(0))) : 0,
    };
  });
  const sum = (net: "devnet" | "mainnet") => curveRows.filter((c) => c.network === net).reduce((s, c) => s + BigInt(c.creatorFeesLamports), 0n).toString();

  const paid = (net: "devnet" | "mainnet") => (feesPaid.find((f) => f.network === net)?._sum.lamports ?? 0n).toString();

  return {
    wallets,
    summary: {
      tokens: tokens.length,
      activeCurves: curves.filter((c) => c.phase === "ACTIVE" || c.phase === "THRESHOLD_REACHED").length,
      migratedCurves: curves.filter((c) => c.phase === "MIGRATED").length,
      needsAttention: curves.filter((c) => c.phase === "MIGRATION_FAILED" || c.phase === "MANUAL_INTERVENTION").length,
      projects: projects.length, locks: locks.length,
      creatorFeesLamports: { devnet: sum("devnet"), mainnet: sum("mainnet") },
      platformFeesPaidLamports: { devnet: paid("devnet"), mainnet: paid("mainnet") },
    },
    tokens, curves: curveRows, projects,
    locks: locks.map((l) => ({ ...l, total: l.total.toFixed(0), claimed: l.claimed.toFixed(0), symbol: known.get(l.mint)?.symbol ?? null, decimals: known.get(l.mint)?.decimals ?? null })),
  };
}
