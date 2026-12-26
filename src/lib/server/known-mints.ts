import "server-only";
/**
 * Symbol and decimals of tokens OZRAN itself knows: SOL, tokens created here and tokens with a bonding curve here. The
 * market providers know no Devnet token, so without this an amount could only be shown in base units (BUG-053).
 */
import { NATIVE_MINT } from "@/lib/solana/constants";
import { db } from "./db";

export type KnownMint = { symbol: string | null; decimals: number };

export async function knownMints(mints: string[]): Promise<Map<string, KnownMint>> {
  const facts = new Map<string, KnownMint>();
  const wanted = [...new Set(mints)];
  const others = wanted.filter((m) => m !== NATIVE_MINT);
  if (others.length) {
    const where = { mint: { in: others } };
    const [curves, tokens] = await Promise.all([
      db.bondingCurve.findMany({ where, select: { mint: true, tokenSymbol: true, decimals: true } }),
      db.token.findMany({ where, select: { mint: true, symbol: true, decimals: true } }),
    ]);
    for (const c of curves) facts.set(c.mint, { symbol: c.tokenSymbol, decimals: c.decimals });
    for (const t of tokens) facts.set(t.mint, { symbol: t.symbol, decimals: t.decimals });
  }
  if (wanted.includes(NATIVE_MINT)) facts.set(NATIVE_MINT, { symbol: "SOL", decimals: 9 });
  return facts;
}
