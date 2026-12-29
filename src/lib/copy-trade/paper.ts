/**
 * Paper copy ledger (pure, unit-tested). Simulated fills at live quotes, so a user can see how copying a wallet
 * would have gone before spending real SOL. Nothing here touches a wallet or the chain.
 */

export type PaperPosition = { mint: string; tokens: bigint; costLamports: bigint; openedAt: number };
export type PaperFill = { at: number; side: "buy" | "sell"; mint: string; label: string; solLamports: bigint; tokens: bigint };
export type PaperBook = { positions: PaperPosition[]; fills: PaperFill[]; realizedLamports: bigint; spentLamports: bigint };

export const emptyBook = (): PaperBook => ({ positions: [], fills: [], realizedLamports: 0n, spentLamports: 0n });

const MAX_FILLS = 200;

/** Simulated buy: `solIn` lamports for `tokensOut` (the quote's expected output). */
export function paperBuy(book: PaperBook, f: { at: number; mint: string; label: string; solIn: bigint; tokensOut: bigint }): PaperBook {
  if (f.solIn <= 0n || f.tokensOut <= 0n) return book;
  const existing = book.positions.find((p) => p.mint === f.mint);
  const positions = existing
    ? book.positions.map((p) => (p.mint === f.mint ? { ...p, tokens: p.tokens + f.tokensOut, costLamports: p.costLamports + f.solIn } : p))
    : [...book.positions, { mint: f.mint, tokens: f.tokensOut, costLamports: f.solIn, openedAt: f.at }];
  const fill: PaperFill = { at: f.at, side: "buy", mint: f.mint, label: f.label, solLamports: f.solIn, tokens: f.tokensOut };
  return { ...book, positions, spentLamports: book.spentLamports + f.solIn, fills: [fill, ...book.fills].slice(0, MAX_FILLS) };
}

/** Simulated sell of `tokensIn` (capped at the paper position) for `solOut`. Realizes PnL against the average cost. */
export function paperSell(book: PaperBook, f: { at: number; mint: string; label: string; tokensIn: bigint; solOut: bigint }): PaperBook {
  const pos = book.positions.find((p) => p.mint === f.mint);
  if (!pos || pos.tokens <= 0n || f.tokensIn <= 0n) return book;
  const sold = f.tokensIn > pos.tokens ? pos.tokens : f.tokensIn;
  const solOut = sold === f.tokensIn ? f.solOut : (f.solOut * sold) / f.tokensIn;
  const costOut = (pos.costLamports * sold) / pos.tokens;
  const left = { ...pos, tokens: pos.tokens - sold, costLamports: pos.costLamports - costOut };
  const positions = left.tokens > 0n ? book.positions.map((p) => (p.mint === f.mint ? left : p)) : book.positions.filter((p) => p.mint !== f.mint);
  const fill: PaperFill = { at: f.at, side: "sell", mint: f.mint, label: f.label, solLamports: solOut, tokens: sold };
  return { ...book, positions, realizedLamports: book.realizedLamports + solOut - costOut, fills: [fill, ...book.fills].slice(0, MAX_FILLS) };
}

/** Totals for display. `values` maps mint → current SOL value of the whole position (from a live sell quote). */
export function paperSummary(book: PaperBook, values: ReadonlyMap<string, bigint | null>) {
  let open = 0n;
  let cost = 0n;
  let priced = true;
  for (const p of book.positions) {
    const v = values.get(p.mint);
    cost += p.costLamports;
    if (v == null) priced = false;
    else open += v;
  }
  return { openCostLamports: cost, openValueLamports: priced ? open : null, unrealizedLamports: priced ? open - cost : null, realizedLamports: book.realizedLamports };
}

/** JSON round-trip with bigints as strings (for localStorage). */
export function serializeBook(b: PaperBook): string {
  return JSON.stringify(b, (_k, v) => (typeof v === "bigint" ? `\u0000big:${v}` : v));
}
export function parseBook(raw: string | null): PaperBook {
  if (!raw) return emptyBook();
  try {
    const b = JSON.parse(raw, (_k, v) => (typeof v === "string" && v.startsWith("\u0000big:") ? BigInt(v.slice(5)) : v)) as PaperBook;
    if (!Array.isArray(b.positions) || !Array.isArray(b.fills)) return emptyBook();
    return b;
  } catch {
    return emptyBook();
  }
}
