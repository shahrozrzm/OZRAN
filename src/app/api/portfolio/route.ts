import { ok, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { getPrices } from "@/lib/market";
import { fillFacts, sumValue } from "@/lib/portfolio-value";
import { scanWalletHoldings } from "@/lib/solana/scan-wallet";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { zNetwork } from "@/lib/server/validators";

type Position = { mint: string; symbol: string | null; name: string | null; icon: string | null; decimals: number; uiAmount: number; priceUsd: number | null; valueUsd: number | null; change24h: number | null; wallets: Record<string, number>; likelyNft: boolean };

/**
 * Aggregated holdings of the user's linked wallets, read live from the chain and priced by Jupiter.
 * Unpriced assets are reported separately and never assigned a value.
 */
export const GET = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`portfolio:${user.id}`, 20, 60_000);
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "mainnet");
  const wallets = await db.wallet.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
  if (!wallets.length) return ok({ network, wallets: [], positions: [], totals: null, errors: [] });
  if (wallets.length > 10) throw Errors.badRequest("Portfolio supports up to 10 linked wallets");

  const errors: { address: string; message: string }[] = [];
  const scans = await Promise.all(wallets.map((w) => cached(`portfolio:${network}:${w.address}`, 60_000, () => scanWalletHoldings(w.address, network)).catch((e: Error) => { errors.push({ address: w.address, message: e.message }); return null; })));

  const pos = new Map<string, Position>();
  const add = (mint: string, wallet: string, p: Omit<Position, "wallets" | "uiAmount" | "valueUsd" | "change24h"> & { uiAmount: number }) => {
    const cur = fillFacts(pos.get(mint) ?? { ...p, uiAmount: 0, valueUsd: null, change24h: null, wallets: {} }, p);
    cur.uiAmount += p.uiAmount;
    cur.wallets[wallet] = (cur.wallets[wallet] ?? 0) + p.uiAmount;
    pos.set(mint, cur);
  };
  scans.forEach((s, i) => {
    if (!s) return;
    const w = wallets[i].address;
    if (s.sol > 0) add(NATIVE_MINT, w, { mint: NATIVE_MINT, symbol: "SOL", name: "Solana", icon: null, decimals: 9, uiAmount: s.sol, priceUsd: s.solPriceUsd, likelyNft: false });
    for (const h of s.holdings) add(h.mint, w, { mint: h.mint, symbol: h.symbol, name: h.name, icon: h.icon, decimals: h.decimals, uiAmount: h.uiAmount, priceUsd: h.priceUsd, likelyNft: h.likelyNft });
  });

  // 24h change comes from Jupiter's price API on mainnet; devnet assets have no market.
  let changes: Record<string, { priceChange24h: number | null }> = {};
  if (network === "mainnet" && pos.size) changes = await getPrices([...pos.keys()].slice(0, 200)).catch(() => ({}));
  const positions = [...pos.values()].map((p) => ({ ...p, valueUsd: p.priceUsd != null ? p.priceUsd * p.uiAmount : null, change24h: changes[p.mint]?.priceChange24h ?? null }));
  positions.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || b.uiAmount - a.uiAmount);

  const priced = positions.filter((p) => p.valueUsd != null);
  const total = sumValue(positions.map((p) => p.valueUsd));
  // Value 24h ago implied by each asset's own % change: v / (1 + c/100).
  const withChange = priced.filter((p) => p.change24h != null);
  const prev = withChange.reduce((s, p) => s + p.valueUsd! / (1 + p.change24h! / 100), 0);
  const cur = withChange.reduce((s, p) => s + p.valueUsd!, 0);
  return ok({
    network,
    wallets: wallets.map((w, i) => ({ address: w.address, label: w.label, valueUsd: scans[i] ? sumValue(positions.filter((p) => p.wallets[w.address]).map((p) => (p.priceUsd != null ? p.wallets[w.address] * p.priceUsd : null))) : null, error: !scans[i] })),
    positions,
    totals: network === "mainnet" ? { valueUsd: total, change24hUsd: withChange.length ? cur - prev : null, change24hPct: withChange.length && prev > 0 ? ((cur - prev) / prev) * 100 : null, unpriced: positions.filter((p) => p.valueUsd == null && !p.likelyNft).length, assets: positions.length } : null,
    errors,
    readAt: new Date().toISOString(),
  });
});
