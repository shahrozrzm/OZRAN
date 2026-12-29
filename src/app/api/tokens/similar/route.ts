import { z } from "zod";
import { ok, parseQuery, route, ipKey } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { searchTokens } from "@/lib/market";

type Match = { mint: string; name: string; symbol: string; verified: boolean; marketCap: number | null; source: "ozran" | "jupiter" };

/**
 * Look-alike check for the token creator: existing tokens that already use this ticker or name.
 * Advisory only. Many tokens legitimately share a ticker; the creator decides, nothing is blocked.
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`similar:${ipKey(req)}`, 60, 60_000);
  const q = parseQuery(req, z.object({
    name: z.string().trim().max(64).default(""),
    symbol: z.string().trim().max(16).default(""),
    network: z.enum(["devnet", "mainnet"]).default("mainnet"),
  }));
  const symbol = q.symbol.toUpperCase();
  const name = q.name.toLowerCase();
  if (symbol.length < 2 && name.length < 3) return ok({ matches: [] as Match[], symbolCount: 0, verifiedCount: 0 });

  const ours = await db.token.findMany({
    where: { network: q.network, OR: [...(symbol.length >= 2 ? [{ symbol: { equals: symbol, mode: "insensitive" as const } }] : []), ...(name.length >= 3 ? [{ name: { equals: q.name, mode: "insensitive" as const } }] : [])] },
    take: 5, orderBy: { createdAt: "desc" }, select: { mint: true, name: true, symbol: true },
  });
  // Jupiter indexes Mainnet only.
  let incomplete = false; // the search did not answer: "nothing found" would be wrong (BUG-062)
  const market = q.network === "mainnet" && symbol.length >= 2 ? await searchTokens(symbol).catch(() => { incomplete = true; return []; }) : [];
  const same = market.filter((t) => t.symbol.toUpperCase() === symbol || (name.length >= 3 && t.name.toLowerCase() === name));

  const seen = new Set<string>();
  const matches: Match[] = [];
  for (const t of [...same].sort((a, b) => Number(b.verified) - Number(a.verified) || (b.marketCap ?? 0) - (a.marketCap ?? 0))) {
    if (seen.has(t.id)) continue; seen.add(t.id);
    matches.push({ mint: t.id, name: t.name, symbol: t.symbol, verified: t.verified, marketCap: t.marketCap, source: "jupiter" });
  }
  for (const t of ours) if (!seen.has(t.mint)) { seen.add(t.mint); matches.push({ ...t, verified: false, marketCap: null, source: "ozran" }); }
  return ok({ matches: matches.slice(0, 5), symbolCount: matches.length, verifiedCount: matches.filter((m) => m.verified).length, incomplete });
});
