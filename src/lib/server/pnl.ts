import "server-only";
/**
 * Profit and loss for the Transaction Center, from OZRAN's own verified records only: curve trades indexed from the
 * program's events (for the user's linked wallets) and swaps recorded from confirmed transactions. See
 * src/lib/trade/pnl.ts for the method and its limits.
 *
 * Price for unrealized P&L, never estimated:
 * - a curve that still trades: its reserves as last indexed from the chain (`priceAt` says when);
 * - a migrated curve: the Raydium pool address, read live by the browser;
 * - anything else: none, so unrealized P&L is unknown.
 */
import { db } from "./db";
import { verifiedWallets } from "./tx-center";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { computePositions, curveTradeToPnl, swapToPnl, unrealized, type PnlNetwork, type PnlTrade } from "@/lib/trade/pnl";

/** Enough for any Devnet beta account; if a user ever has more, the oldest are left out and `truncated` says so. */
const MAX_PER_SOURCE = 2_000;

export type PnlPrice =
  | { source: "curve"; solReserve: string; tokenReserve: string; at: string }
  | { source: "pool"; pool: string }
  | null;

export type PnlRow = {
  network: PnlNetwork; mint: string; symbol: string | null; decimals: number | null;
  buys: number; sells: number; held: string; cost: string; realized: string; spent: string; received: string;
  /** Lamports, from a curve price; null when the price is not known here (see `price`). */
  unrealized: string | null;
  price: PnlPrice;
  incomplete: boolean;
};

export async function pnlForUser(userId: string): Promise<{ rows: PnlRow[]; truncated: boolean }> {
  const wallets = await verifiedWallets(userId);
  const [trades, swaps] = await Promise.all([
    wallets.length
      ? db.curveTrade.findMany({
          where: { trader: { in: wallets } }, orderBy: { ts: "desc" }, take: MAX_PER_SOURCE,
          select: { isBuy: true, solAmount: true, tokenAmount: true, platformFee: true, creatorFee: true, ts: true, curve: { select: { network: true, mint: true } } },
        })
      : Promise.resolve([]),
    db.tradingHistory.findMany({
      where: { userId, OR: [{ inputMint: NATIVE_MINT }, { outputMint: NATIVE_MINT }] }, orderBy: { createdAt: "desc" }, take: MAX_PER_SOURCE,
      select: { network: true, signature: true, inputMint: true, outputMint: true, inAmount: true, outAmount: true, createdAt: true },
    }),
  ]);
  const fees = swaps.length
    ? await db.feeReceipt.findMany({ where: { feeKey: "trading_bps", signature: { in: swaps.map((s) => s.signature) } }, select: { signature: true, network: true, lamports: true } })
    : [];
  const feeOf = new Map(fees.map((f) => [`${f.network}:${f.signature}`, f.lamports]));

  const big = (d: { toFixed(): string }) => BigInt(d.toFixed());
  const input: PnlTrade[] = [];
  for (const t of trades) input.push(curveTradeToPnl({
    network: t.curve.network, mint: t.curve.mint, at: t.ts.toISOString(), isBuy: t.isBuy,
    solAmount: big(t.solAmount), tokenAmount: big(t.tokenAmount), platformFee: big(t.platformFee), creatorFee: big(t.creatorFee),
  }));
  for (const s of swaps) {
    const p = swapToPnl({
      network: s.network, at: s.createdAt.toISOString(), inputMint: s.inputMint, outputMint: s.outputMint,
      inAmount: big(s.inAmount), outAmount: big(s.outAmount), serviceFee: feeOf.get(`${s.network}:${s.signature}`) ?? 0n,
    }, NATIVE_MINT);
    if (p) input.push(p);
  }
  const positions = computePositions(input);
  if (!positions.length) return { rows: [], truncated: false };

  const [curves, tokens] = await Promise.all([
    db.bondingCurve.findMany({
      where: { OR: positions.map((p) => ({ mint: p.mint, network: p.network })) },
      select: { mint: true, network: true, tokenSymbol: true, decimals: true, phase: true, vs: true, vt: true, indexedAt: true, pool: true },
    }),
    db.token.findMany({ where: { OR: positions.map((p) => ({ mint: p.mint, network: p.network })) }, select: { mint: true, network: true, symbol: true, decimals: true } }),
  ]);
  const curveOf = new Map(curves.map((c) => [`${c.network}:${c.mint}`, c]));
  const tokenOf = new Map(tokens.map((t) => [`${t.network}:${t.mint}`, t]));

  const rows = positions.map((p): PnlRow => {
    const key = `${p.network}:${p.mint}`;
    const c = curveOf.get(key);
    const tk = tokenOf.get(key);
    let price: PnlPrice = null;
    let unreal: bigint | null = p.held === 0n ? 0n : null;
    if (p.held > 0n && c) {
      if (c.phase === "ACTIVE") {
        const solReserve = big(c.vs), tokenReserve = big(c.vt);
        price = { source: "curve", solReserve: solReserve.toString(), tokenReserve: tokenReserve.toString(), at: c.indexedAt.toISOString() };
        unreal = unrealized(p, { solReserve, tokenReserve });
      } else if (c.phase === "MIGRATED" && c.pool) {
        price = { source: "pool", pool: c.pool };
      }
    }
    return {
      network: p.network, mint: p.mint, symbol: c?.tokenSymbol ?? tk?.symbol ?? null, decimals: c?.decimals ?? tk?.decimals ?? null,
      buys: p.buys, sells: p.sells, held: p.held.toString(), cost: p.cost.toString(), realized: p.realized.toString(),
      spent: p.spent.toString(), received: p.received.toString(), unrealized: unreal == null ? null : unreal.toString(), price, incomplete: p.incomplete,
    };
  });
  rows.sort((a, b) => (a.network !== b.network ? (a.network === "mainnet" ? -1 : 1) : Number(BigInt(b.spent) - BigInt(a.spent))));
  return { rows, truncated: trades.length === MAX_PER_SOURCE || swaps.length === MAX_PER_SOURCE };
}
