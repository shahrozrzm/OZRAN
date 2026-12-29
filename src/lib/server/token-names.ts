import "server-only";
import { getTokensByIds } from "@/lib/market";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { knownMints } from "./known-mints";

export type TokenName = { symbol: string; verified: boolean };

/**
 * Symbols for a list of orders, so that a person sees what an order is about before cancelling it (BUG-137). Anybody can
 * give a token any symbol: `verified` says whether the page may show it without the address. Never fails: a list without
 * names is better than no list.
 */
export async function tokenNames(mints: string[]): Promise<Record<string, TokenName>> {
  const names: Record<string, TokenName> = { [NATIVE_MINT]: { symbol: "SOL", verified: true } };
  const wanted = [...new Set(mints)].filter((m) => m !== NATIVE_MINT).slice(0, 100);
  if (!wanted.length) return names;
  for (const t of await getTokensByIds(wanted).catch(() => [])) names[t.id] = { symbol: t.symbol, verified: t.verified };
  const rest = wanted.filter((m) => !names[m]);
  if (rest.length) for (const [mint, k] of await knownMints(rest).catch(() => new Map<string, { symbol: string | null }>())) if (k.symbol) names[mint] = { symbol: k.symbol, verified: false };
  return names;
}
