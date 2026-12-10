import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/server/session";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { cached } from "@/lib/market/cache";
import { leaderSignals } from "@/lib/copy-trade/signals";
import { leaderStats } from "@/lib/copy-trade/stats";

const WINDOW = 60;

/** Track record of a wallet from its last on-chain transactions. Read-only; history, not a forecast. */
export const GET = route(async (req) => {
  await requireUser();
  await enforceRateLimit(`copy-leader:${clientIp(req)}`, 10, 60_000);
  const q = parseQuery(req, z.object({ address: zAddress, network: zNetwork.default("mainnet") }));
  const stats = await cached(`copy-leader:${q.network}:${q.address}`, 10 * 60_000, async () => leaderStats(await leaderSignals(q.network, q.address, WINDOW)));
  return ok({ address: q.address, network: q.network, scanned: WINDOW, stats, readAt: new Date().toISOString() });
});
