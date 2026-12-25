import "server-only";
/**
 * Transaction Center: one list of a user's transactions from every place OZRAN records them.
 *
 * Status comes from the record that verified it: token creations are confirmed only after the server read the
 * transaction on chain; curve trades are indexed from program events; swaps are recorded after the server checked
 * the confirmed transaction. A record that has not been verified stays "pending" (or "prepared" when it was never
 * sent). Nothing here marks a transaction successful on its own.
 */
import { db } from "./db";

export type TxCenterStatus = "prepared" | "pending" | "confirmed" | "failed" | "expired";
export type TxCenterItem = {
  id: string; source: "token_creation" | "transaction" | "swap" | "curve_trade";
  kind: string; status: TxCenterStatus; network: "devnet" | "mainnet"; signature: string | null; wallet: string; at: string;
  networkFeeLamports: string | null; platformFeeLamports: string | null; creatorFeeLamports: string | null;
  summary: Record<string, string | null>; error: string | null;
};

const PER_SOURCE = 50;
const lam = (v: { toString(): string } | null | undefined) => (v == null ? null : v.toString());

export async function verifiedWallets(userId: string) {
  return (await db.wallet.findMany({ where: { userId }, select: { address: true } })).map((w) => w.address);
}

/** Newest first; `before` pages back by time. Each source is capped, then merged, so one page is at most `limit`. */
export async function listTransactions(userId: string, opts: { before?: Date; limit?: number } = {}): Promise<{ items: TxCenterItem[]; nextBefore: string | null }> {
  const limit = Math.min(opts.limit ?? PER_SOURCE, PER_SOURCE);
  const time = opts.before ? { lt: opts.before } : undefined;
  const wallets = await verifiedWallets(userId);
  const [creations, txs, swaps, trades] = await Promise.all([
    db.tokenCreation.findMany({
      where: { userId, ...(time && { updatedAt: time }) }, orderBy: { updatedAt: "desc" }, take: limit,
      include: { metadata: { select: { name: true, symbol: true } } },
    }),
    db.transaction.findMany({ where: { userId, ...(time && { createdAt: time }) }, orderBy: { createdAt: "desc" }, take: limit }),
    db.tradingHistory.findMany({ where: { userId, ...(time && { createdAt: time }) }, orderBy: { createdAt: "desc" }, take: limit }),
    wallets.length
      ? db.curveTrade.findMany({
          where: { trader: { in: wallets }, ...(time && { ts: time }) }, orderBy: { ts: "desc" }, take: limit,
          include: { curve: { select: { address: true, network: true, mint: true, tokenSymbol: true } } },
        })
      : Promise.resolve([]),
  ]);

  const items: TxCenterItem[] = [];
  const creationStatus: Record<string, TxCenterStatus> = { PREPARED: "prepared", SUBMITTED: "pending", CONFIRMED: "confirmed", FAILED: "failed", EXPIRED: "expired" };
  for (const c of creations) items.push({
    id: `tc_${c.id}`, source: "token_creation", kind: "token_create", status: creationStatus[c.status], network: c.network, signature: c.signature,
    wallet: c.wallet, at: c.updatedAt.toISOString(), networkFeeLamports: null, platformFeeLamports: c.feeLamports > 0n ? lam(c.feeLamports) : null, creatorFeeLamports: null,
    summary: { mint: c.mint, symbol: c.metadata?.symbol ?? null, name: c.metadata?.name ?? null, supply: c.totalSupply.toString() }, error: c.error,
  });
  const txStatus: Record<string, TxCenterStatus> = { PENDING: "pending", CONFIRMED: "confirmed", FAILED: "failed" };
  // BUG-018: a token creation also writes a transaction record with the same signature. Show it once: the creation
  // entry (it has the token and the platform fee), with the network fee taken from the record.
  const creationBySig = new Map(items.filter((i) => i.signature).map((i) => [`${i.network}:${i.signature}`, i]));
  for (const t of txs) {
    const creation = t.kind === "token_create" ? creationBySig.get(`${t.network}:${t.signature}`) : undefined;
    if (creation) {
      creation.networkFeeLamports ??= lam(t.feeLamports);
      continue;
    }
    items.push({
    id: `tx_${t.id}`, source: "transaction", kind: t.kind, status: txStatus[t.status], network: t.network, signature: t.signature, wallet: t.wallet,
    at: t.createdAt.toISOString(), networkFeeLamports: lam(t.feeLamports), platformFeeLamports: null, creatorFeeLamports: null, summary: {}, error: t.error,
    });
  }
  const seen = new Set(items.map((i) => i.signature).filter(Boolean));
  for (const s of swaps) {
    if (seen.has(s.signature)) continue;
    items.push({
      id: `sw_${s.id}`, source: "swap", kind: "swap", status: "confirmed", network: s.network, signature: s.signature, wallet: s.wallet,
      at: s.createdAt.toISOString(), networkFeeLamports: null, platformFeeLamports: null, creatorFeeLamports: null,
      summary: { inputMint: s.inputMint, outputMint: s.outputMint, inAmount: s.inAmount.toFixed(0), outAmount: s.outAmount.toFixed(0) }, error: null,
    });
  }
  for (const t of trades) items.push({
    id: `ct_${t.id}`, source: "curve_trade", kind: t.isBuy ? "curve_buy" : "curve_sell", status: "confirmed", network: t.curve.network, signature: t.signature,
    wallet: t.trader, at: t.ts.toISOString(), networkFeeLamports: null, platformFeeLamports: t.platformFee.toFixed(0), creatorFeeLamports: t.creatorFee.toFixed(0),
    summary: { curve: t.curve.address, mint: t.curve.mint, symbol: t.curve.tokenSymbol, solLamports: t.solAmount.toFixed(0), tokenBaseUnits: t.tokenAmount.toFixed(0) }, error: null,
  });

  items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const page = items.slice(0, limit);
  // OZRAN's fee of a swap is in the fee ledger, taken from the same transaction (CR-14).
  const swapped = page.filter((i) => i.signature && i.platformFeeLamports === null);
  if (swapped.length) {
    const paid = await db.feeReceipt.findMany({ where: { signature: { in: swapped.map((i) => i.signature!) } }, select: { signature: true, network: true, lamports: true } });
    for (const i of swapped) i.platformFeeLamports = lam(paid.find((p) => p.signature === i.signature && p.network === i.network)?.lamports);
  }
  return { items: page, nextBefore: items.length > limit || [creations, txs, swaps, trades].some((x) => x.length === limit) ? page[page.length - 1]?.at ?? null : null };
}
