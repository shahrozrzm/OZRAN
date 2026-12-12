import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zNetwork } from "@/lib/server/validators";
import { rankItems, sponsored } from "@/lib/server/curve-views";
import { RANKING_CRITERIA, RANK_TABS, paginate, rank } from "@/lib/launchpad/ranking";

const WINDOW = { "1h": 3600, "24h": 86_400, "7d": 7 * 86_400 } as const;

/**
 * Public: bonding-curve launches, ranked by one transparent criterion per tab (returned as `criteria`). Safety
 * signals never change the order; sponsored placements come back separately and are always labelled.
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`curves:${clientIp(req)}`, 120, 60_000);
  const q = parseQuery(req, z.object({
    network: zNetwork.default("devnet"),
    tab: z.enum(RANK_TABS as [string, ...string[]]).default("trending"),
    window: z.enum(["1h", "24h", "7d"]).default("24h"),
    q: z.string().trim().max(64).optional(),
    lpMode: z.enum(["burn", "lock"]).optional(),
    reviewed: z.enum(["1", "0"]).optional(),
    protected: z.enum(["1", "0"]).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  }));
  const tab = q.tab as (typeof RANK_TABS)[number];
  const items = await rankItems(q.network, WINDOW[q.window]);
  const ranked = rank(items, tab, { q: q.q, lpMode: q.lpMode, reviewedOnly: q.reviewed === "1", protectedOnly: q.protected === "1" });
  return ok({
    network: q.network, tab, window: q.window, criteria: RANKING_CRITERIA[tab],
    ...paginate(ranked, q.page, q.pageSize),
    sponsored: q.page === 1 ? await sponsored(q.network) : [],
  });
});
