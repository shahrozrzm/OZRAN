import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { filterTokens, getCategory, sortTokens, getMajors } from "@/lib/market";

const Q = z.object({
  category: z.enum(["majors", "trending", "top", "organic", "new", "verified", "boosted"]).default("top"),
  interval: z.enum(["5m", "1h", "6h", "24h"]).default("24h"),
  sort: z.enum(["marketCap", "volume24h", "change24h", "priceUsd", "liquidity", "holders", "createdAt"]).optional(),
  dir: z.enum(["asc", "desc"]).default("desc"),
  q: z.string().max(64).optional(),
  verified: z.enum(["true", "false"]).optional(),
  minLiquidity: z.coerce.number().min(0).optional(),
  page: z.coerce.number().int().min(1).max(100).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
});

export const GET = route(async (req) => {
  enforceRateLimit(`market:${clientIp(req)}`, 120, 60_000);
  const p = parseQuery(req, Q);
  let degraded = false;
  const all = await upstream(async () => {
    if (p.category === "majors") {
      const r = await getMajors();
      degraded = r.degraded;
      return r.items;
    }
    return getCategory(p.category, p.interval);
  });
  const filtered = sortTokens(filterTokens(all, { q: p.q, verifiedOnly: p.verified === "true", minLiquidity: p.minLiquidity }), p.sort, p.dir);
  const start = (p.page - 1) * p.pageSize;
  return ok({
    items: filtered.slice(start, start + p.pageSize).map((t, i) => ({ ...t, rank: t.rank ?? start + i + 1 })),
    total: filtered.length,
    page: p.page,
    pageSize: p.pageSize,
    degraded,
    fetchedAt: new Date().toISOString(),
  });
});
