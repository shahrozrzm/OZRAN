import { ok, route, clientIp, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { readSale } from "@/lib/server/launchpad-sale";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import { unlockView } from "@/lib/intel/unlocks";

/**
 * Unlock tracker: every approved project with an on-chain OZRAN sale, its vesting terms and unlock timeline.
 * All numbers come from the sale account on the chain; nothing is taken from the project's own description.
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`unlocks:${clientIp(req)}`, 30, 60_000);
  const data = await cached("intel:unlocks", 60_000, async () => {
    const launches = await db.launch.findMany({
      where: { saleAccount: { not: null }, saleProgramId: LAUNCHPAD_PROGRAM_ID, project: { status: "APPROVED" } },
      select: { saleAccount: true, project: { select: { id: true, slug: true, name: true, tokenSymbol: true, logoUrl: true, network: true, tokenMint: true } } },
      orderBy: { createdAt: "desc" }, take: 50,
    });
    const now = Math.floor(Date.now() / 1000);
    const rows = await Promise.all(launches.map(async (l) => {
      const s = await readSale(l.project.network, l.saleAccount!).catch(() => null);
      if (!s) return null;
      return {
        project: l.project, sale: l.saleAccount!, tokenMint: s.tokenMint.toBase58(),
        terms: { tgeBps: s.tgeBps, cliffSeconds: s.cliffSeconds, vestingSeconds: s.vestingSeconds },
        totalEntitled: s.totalEntitled, totalClaimed: s.totalClaimed,
        view: unlockView(s, now),
      };
    }));
    return serialize({ now, items: rows.filter(Boolean) });
  });
  return ok(data);
});
