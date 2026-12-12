import { z } from "zod";
import { ok, parseQuery, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { db } from "@/lib/server/db";
import { cached } from "@/lib/market/cache";
import { largestHolders, tradeRows } from "@/lib/server/curve-views";
import { bucketFor, candles, firstBlockBuyers, summarize, topBuyerShare, WINDOW_SECONDS } from "@/lib/launchpad/curve-analytics";
import { priceOf } from "@/lib/launchpad/curve-analytics";

/**
 * Public launch analytics for one curve, computed from indexed on-chain trades (cached 20 s) plus the chain's largest
 * token accounts (cached 60 s). Curve-only figures (top buyers, first-block buyers) are marked as estimates.
 */
export const GET = route<{ params: Promise<{ address: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`curve-analytics:${clientIp(req)}`, 60, 60_000);
  const address = zAddress.parse((await params).address);
  const { network, window } = parseQuery(req, z.object({ network: zNetwork.default("devnet"), window: z.enum(["1h", "24h", "7d", "all"]).default("24h") }));
  const curve = await db.bondingCurve.findUnique({ where: { address_network: { address, network } } });
  if (!curve) throw Errors.notFound("Curve");
  const data = await cached(`curve:analytics:${network}:${address}:${window}`, 20_000, async () => {
    const rows = await db.curveTrade.findMany({ where: { curveId: curve.id }, orderBy: [{ ts: "asc" }, { eventIndex: "asc" }], take: 20_000 });
    const trades = tradeRows(rows);
    const now = Math.floor(Date.now() / 1000);
    const w = WINDOW_SECONDS[window];
    const shown = w == null ? trades : trades.filter((t) => t.ts >= now - w);
    const span = shown.length ? Math.max(60, now - shown[0].ts) : 3600;
    const startPrice = priceOf(BigInt(curve.virtualSol.toString()), BigInt(curve.virtualToken.toString()), curve.decimals);
    const before = w == null ? undefined : [...trades].reverse().find((t) => t.ts < now - w);
    return {
      window, summary: summarize(trades, curve.decimals, now, window),
      windows: { "1h": summarize(trades, curve.decimals, now, "1h"), "24h": summarize(trades, curve.decimals, now, "24h"), "7d": summarize(trades, curve.decimals, now, "7d") },
      candles: candles(shown, bucketFor(span), curve.decimals, before ? priceOf(before.vs, before.vt, curve.decimals) : startPrice),
      estimated: { topBuyersPct: topBuyerShare(trades, 10), firstBlockBuyers: firstBlockBuyers(rows.map((r, i) => ({ ...trades[i], slot: r.slot }))) },
      tradesIndexed: trades.length, truncated: rows.length === 20_000, indexedAt: curve.indexedAt.toISOString(),
    };
  });
  const holders = await largestHolders(network, curve.mint).catch(() => null);
  return ok({ ...data, holders });
});
