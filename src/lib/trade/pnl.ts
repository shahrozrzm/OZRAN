/**
 * Profit and loss in SOL from the trades OZRAN recorded (curve trades and SOL swaps). Pure: unit-tested.
 *
 * Method: average cost, per network and mint, in time order.
 * - A buy adds its tokens and the SOL it cost (fees included) to the position.
 * - A sell takes tokens out at the position's average cost; realized P&L = SOL received (after fees) − that cost.
 * - Tokens OZRAN did not see arrive (bought elsewhere, received by transfer) have no known cost. A sell of more than
 *   the recorded position only counts the recorded part, and the position is marked `incomplete`.
 * - Unrealized P&L needs a current price from a real source (the curve's indexed reserves or a pool read on chain).
 *   Without one it is unknown, never estimated.
 * Network fees are not included. Devnet and Mainnet are never added together.
 */
export type PnlNetwork = "devnet" | "mainnet";
export type PnlTrade = {
  network: PnlNetwork;
  mint: string;
  /** ISO time; trades are applied in this order. */
  at: string;
  side: "buy" | "sell";
  /** buy: SOL paid including fees; sell: SOL received after fees. Lamports. */
  sol: bigint;
  /** Token base units bought or sold. */
  tokens: bigint;
};

export type PnlPosition = {
  network: PnlNetwork;
  mint: string;
  buys: number;
  sells: number;
  /** Tokens still held according to the recorded trades (not the wallet balance). */
  held: bigint;
  /** Cost of the held tokens at average cost, lamports. */
  cost: bigint;
  realized: bigint;
  /** SOL paid on all recorded buys and received on all recorded sells, lamports. */
  spent: bigint;
  received: bigint;
  /** A sell was larger than the recorded position: part of it has no known cost and is left out. */
  incomplete: boolean;
};

export function computePositions(trades: PnlTrade[]): PnlPosition[] {
  const sorted = [...trades].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.side === b.side ? 0 : a.side === "buy" ? -1 : 1));
  const map = new Map<string, PnlPosition>();
  for (const t of sorted) {
    if (t.tokens <= 0n || t.sol < 0n) continue;
    const key = `${t.network}:${t.mint}`;
    let p = map.get(key);
    if (!p) {
      p = { network: t.network, mint: t.mint, buys: 0, sells: 0, held: 0n, cost: 0n, realized: 0n, spent: 0n, received: 0n, incomplete: false };
      map.set(key, p);
    }
    if (t.side === "buy") {
      p.buys++;
      p.held += t.tokens;
      p.cost += t.sol;
      p.spent += t.sol;
      continue;
    }
    p.sells++;
    p.received += t.sol;
    if (p.held === 0n) {
      p.incomplete = true;
      continue;
    }
    const part = t.tokens > p.held ? p.held : t.tokens;
    if (part < t.tokens) p.incomplete = true;
    const costOut = (p.cost * part) / p.held;
    const proceeds = (t.sol * part) / t.tokens;
    p.realized += proceeds - costOut;
    p.held -= part;
    p.cost -= costOut;
    if (p.held === 0n) p.cost = 0n;
  }
  return [...map.values()];
}

/** Value of `tokens` at a spot price given as reserves (lamports per token base unit = solReserve / tokenReserve). */
export function spotValue(tokens: bigint, solReserve: bigint, tokenReserve: bigint): bigint | null {
  if (solReserve <= 0n || tokenReserve <= 0n) return null;
  return (tokens * solReserve) / tokenReserve;
}

/** Unrealized P&L of the held tokens at a spot price, or null when no price is known. */
export function unrealized(p: Pick<PnlPosition, "held" | "cost">, price: { solReserve: bigint; tokenReserve: bigint } | null): bigint | null {
  if (p.held === 0n) return 0n;
  if (!price) return null;
  const value = spotValue(p.held, price.solReserve, price.tokenReserve);
  return value == null ? null : value - p.cost;
}

/** Curve event → P&L trade. Buy events carry SOL into the curve before fees; sell events carry gross SOL. */
export function curveTradeToPnl(t: { network: PnlNetwork; mint: string; at: string; isBuy: boolean; solAmount: bigint; tokenAmount: bigint; platformFee: bigint; creatorFee: bigint }): PnlTrade {
  const fees = t.platformFee + t.creatorFee;
  return { network: t.network, mint: t.mint, at: t.at, side: t.isBuy ? "buy" : "sell", sol: t.isBuy ? t.solAmount + fees : t.solAmount - fees, tokens: t.tokenAmount };
}

/**
 * Recorded swap → P&L trade, only when one side is SOL. The record keeps the OZRAN service fee out of the amounts
 * (it has its own receipt), so it is added back: a buy cost it, a sell received that much less.
 */
export function swapToPnl(s: { network: PnlNetwork; at: string; inputMint: string; outputMint: string; inAmount: bigint; outAmount: bigint; serviceFee: bigint }, solMint: string): PnlTrade | null {
  if (s.inputMint === solMint && s.outputMint !== solMint) return { network: s.network, mint: s.outputMint, at: s.at, side: "buy", sol: s.inAmount + s.serviceFee, tokens: s.outAmount };
  if (s.outputMint === solMint && s.inputMint !== solMint) return { network: s.network, mint: s.inputMint, at: s.at, side: "sell", sol: s.outAmount - s.serviceFee, tokens: s.inAmount };
  return null;
}
