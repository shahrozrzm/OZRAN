import { ok, route, ipKey } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { zNetwork } from "@/lib/server/validators";
import { cached } from "@/lib/market/cache";
import { followedSignals, suggestedBuyLamports, type CopySignal } from "@/lib/copy-trade/signals";

/** Recent swaps of the wallets the user follows on one network, with a suggested copy size. Read-only. */
export const GET = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`copy-signals:${ipKey(req)}`, 20, 60_000);
  const network = zNetwork.parse(req.nextUrl.searchParams.get("network") ?? "mainnet");
  const follows = await db.copyFollow.findMany({ where: { userId: user.id, network, enabled: true }, orderBy: { createdAt: "asc" }, take: 25 }); // 25 = the most one person can follow
  const leaders = follows.map((f) => f.address).sort();
  const { signals: byLeader, partial } = leaders.length
    ? await cached(`copy:${network}:${leaders.join(",")}`, 15_000, () => followedSignals(network, leaders))
    : { signals: new Map<string, CopySignal[]>(), partial: false };
  const results = follows.map((f) => (byLeader.get(f.address) ?? [])
    .filter((s) => s.side === "buy" || f.copySells)
    .map((s) => ({ ...s, followId: f.id, leader: f.address, label: f.label, slippageBps: f.slippageBps, suggestedLamports: s.side === "buy" ? suggestedBuyLamports(f, BigInt(s.solLamports)).toString() : null })));
  const signals = results.flat().sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0)).slice(0, 60);
  return ok({ signals, following: follows.length, partial });
});
