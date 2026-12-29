/**
 * Launch analytics computed from indexed curve trades (each one a `Traded` event of the program). Pure and unit-tested.
 * Prices come from the curve's own reserves after each trade, so a candle is exactly what the curve quoted — not an
 * external feed. Per-wallet positions only see curve trades (not wallet-to-wallet transfers), so they are labelled
 * "estimated"; holder concentration on the page comes from the chain's largest token accounts instead.
 */
export type TradeRow = { ts: number; isBuy: boolean; solAmount: bigint; tokenAmount: bigint; trader: string; vs: bigint; vt: bigint; platformFee: bigint; creatorFee: bigint; realSol: bigint };
export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number; buys: number; sells: number };
export type WindowKey = "1h" | "24h" | "7d" | "all";
export const WINDOW_SECONDS: Record<WindowKey, number | null> = { "1h": 3600, "24h": 86_400, "7d": 7 * 86_400, all: null };

const LAMPORTS = 1e9;
/** SOL per whole token after a trade. */
export const priceOf = (vs: bigint, vt: bigint, decimals: number) => (vt === 0n ? 0 : Number(vs) / LAMPORTS / (Number(vt) / 10 ** decimals));

export function candles(trades: readonly TradeRow[], bucketSec: number, decimals: number, startPrice?: number): Candle[] {
  const out: Candle[] = [];
  let prev = startPrice;
  for (const t of trades) {
    const p = priceOf(t.vs, t.vt, decimals);
    const b = Math.floor(t.ts / bucketSec) * bucketSec;
    let c = out[out.length - 1];
    if (!c || c.t !== b) {
      const o = prev ?? p;
      c = { t: b, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 0, buys: 0, sells: 0 };
      out.push(c);
    }
    c.h = Math.max(c.h, p);
    c.l = Math.min(c.l, p);
    c.c = p;
    c.v += Number(t.solAmount) / LAMPORTS;
    if (t.isBuy) c.buys++; else c.sells++;
    prev = p;
  }
  return out;
}

/** Bucket size that keeps a chart readable (about 60–120 candles) for the span covered. */
export function bucketFor(spanSec: number) {
  for (const b of [60, 300, 900, 3600, 4 * 3600, 86_400]) if (spanSec / b <= 120) return b;
  return 86_400;
}

export type Summary = {
  trades: number; buys: number; sells: number; volumeSol: number; buyVolumeSol: number; sellVolumeSol: number; netFlowSol: number;
  traders: number; buyers: number; sellers: number; feesSol: number; priceChangePct: number | null; firstTs: number | null; lastTs: number | null;
};

export function summarize(trades: readonly TradeRow[], decimals: number, nowSec: number, window: WindowKey): Summary {
  const w = WINDOW_SECONDS[window];
  const inWin = w == null ? trades : trades.filter((t) => t.ts >= nowSec - w);
  let buyV = 0, sellV = 0, fees = 0, buys = 0, sells = 0;
  const traders = new Set<string>(), buyers = new Set<string>(), sellers = new Set<string>();
  for (const t of inWin) {
    const v = Number(t.solAmount) / LAMPORTS;
    if (t.isBuy) { buyV += v; buys++; buyers.add(t.trader); } else { sellV += v; sells++; sellers.add(t.trader); }
    traders.add(t.trader);
    fees += Number(t.platformFee + t.creatorFee) / LAMPORTS;
  }
  // Price change across the window: from the last price before it (or the first trade in it) to the latest.
  const before = w == null ? undefined : [...trades].reverse().find((t) => t.ts < nowSec - w);
  const from = before ?? inWin[0];
  const to = inWin[inWin.length - 1];
  const p0 = from ? priceOf(from.vs, from.vt, decimals) : null;
  const p1 = to ? priceOf(to.vs, to.vt, decimals) : null;
  return {
    trades: inWin.length, buys, sells, volumeSol: buyV + sellV, buyVolumeSol: buyV, sellVolumeSol: sellV, netFlowSol: buyV - sellV,
    traders: traders.size, buyers: buyers.size, sellers: sellers.size, feesSol: fees,
    priceChangePct: p0 && p1 && to !== from ? ((p1 - p0) / p0) * 100 : null,
    firstTs: inWin[0]?.ts ?? null, lastTs: to?.ts ?? null,
  };
}

/** Net tokens each wallet got from the curve (bought − sold). Estimated: transfers outside the curve are not seen. */
export function curvePositions(trades: readonly TradeRow[]) {
  const m = new Map<string, { bought: bigint; sold: bigint; solIn: bigint; solOut: bigint }>();
  for (const t of trades) {
    const p = m.get(t.trader) ?? { bought: 0n, sold: 0n, solIn: 0n, solOut: 0n };
    if (t.isBuy) { p.bought += t.tokenAmount; p.solIn += t.solAmount; } else { p.sold += t.tokenAmount; p.solOut += t.solAmount; }
    m.set(t.trader, p);
  }
  return [...m.entries()].map(([trader, p]) => ({ trader, ...p, net: p.bought > p.sold ? p.bought - p.sold : 0n })).sort((a, b) => (b.net > a.net ? 1 : b.net < a.net ? -1 : 0));
}

/** Share of the curve's sold tokens held (estimated) by the top `n` curve buyers, in percent. */
export function topBuyerShare(trades: readonly TradeRow[], n = 10) {
  const pos = curvePositions(trades);
  const total = pos.reduce((a, p) => a + p.net, 0n);
  if (total === 0n) return null;
  const top = pos.slice(0, n).reduce((a, p) => a + p.net, 0n);
  return Number((top * 10_000n) / total) / 100;
}

/** Wallets that bought in the same slot as the first trade (a common sniper footprint). Off-chain monitoring only. */
export function firstBlockBuyers(trades: readonly (TradeRow & { slot: bigint | null })[]) {
  const first = trades.find((t) => t.slot != null);
  if (!first) return null;
  return new Set(trades.filter((t) => t.isBuy && t.slot === first.slot).map((t) => t.trader)).size;
}
