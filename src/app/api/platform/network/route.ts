import { ok, route, clientIp } from "@/lib/server/api";
import { rpc } from "@/lib/server/rpc";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";

type Sample = { numTransactions: number; samplePeriodSecs: number; slot: number };
type Epoch = { epoch: number; slotIndex: number; slotsInEpoch: number; absoluteSlot: number; blockHeight?: number };

/** Live Solana figures (mainnet unless ?network=devnet), read directly from the RPC and shared for 10s. Nothing here is estimated. */
export const GET = route(async (req) => {
  // Served from a 10s shared cache, so a generous per-IP limit is safe (many phones share one carrier IP).
  await enforceRateLimit(`network:${clientIp(req)}`, 600, 60_000);
  const network = new URL(req.url).searchParams.get("network") === "devnet" ? "devnet" : "mainnet";
  const data = await cached(`platform:network:${network}`, 10_000, async () => {
    const [epoch, samples] = await Promise.all([
      rpc<Epoch>(network, "getEpochInfo"),
      rpc<Sample[]>(network, "getRecentPerformanceSamples", [5]).catch(() => [] as Sample[]),
    ]);
    const secs = samples.reduce((a, s) => a + s.samplePeriodSecs, 0);
    const tps = secs ? Math.round(samples.reduce((a, s) => a + s.numTransactions, 0) / secs) : null;
    return {
      network,
      slot: epoch.absoluteSlot,
      blockHeight: epoch.blockHeight ?? null,
      epoch: epoch.epoch,
      epochProgress: epoch.slotsInEpoch ? epoch.slotIndex / epoch.slotsInEpoch : null,
      tps,
      readAt: new Date().toISOString(),
    };
  });
  return ok(data);
});
