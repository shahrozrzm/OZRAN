import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { zNetwork } from "@/lib/server/validators";
import { cached } from "@/lib/market/cache";
import { leaderSignals, suggestedBuyLamports } from "@/lib/copy-trade/signals";

/** Recent swaps of the wallets the user follows on one network, with a suggested copy size. Read-only. */
export const GET = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`copy-signals:${clientIp(req)}`, 20, 60_000);
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "mainnet");
  const follows = await db.copyFollow.findMany({ where: { userId: user.id, network, enabled: true }, take: 10 });
  const results = await Promise.all(
    follows.map(async (f) => {
      try {
        const signals = await cached(`copy:${network}:${f.address}`, 20_000, () => leaderSignals(network, f.address));
        return signals
          .filter((s) => s.side === "buy" || f.copySells)
          .map((s) => ({ ...s, followId: f.id, leader: f.address, label: f.label, slippageBps: f.slippageBps, suggestedLamports: s.side === "buy" ? suggestedBuyLamports(f, BigInt(s.solLamports)).toString() : null }));
      } catch {
        return [];
      }
    }),
  );
  const signals = results.flat().sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0)).slice(0, 60);
  return ok({ signals, following: follows.length });
});
