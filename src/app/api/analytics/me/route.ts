import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { getTokensByIds } from "@/lib/market";

/** The signed-in user's own activity recorded by OZRAN (verified on-chain at record time). */
export const GET = route(async (req) => {
  const { user } = await requireUser();
  const q = parseQuery(req, z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }));
  const from = new Date(Date.now() - q.days * 86400_000);
  const [daily, totals, txs, created, topMints] = await Promise.all([
    db.$queryRaw<{ day: Date; n: bigint; usd: string | null }[]>`
      select date_trunc('day', "createdAt" at time zone 'UTC') as day, count(*) as n, sum("usdValue")::text as usd
      from "TradingHistory" where "userId" = ${user.id} and "createdAt" >= ${from} group by 1 order by 1`,
    db.tradingHistory.aggregate({ where: { userId: user.id, createdAt: { gte: from } }, _count: true, _sum: { usdValue: true } }),
    db.transaction.groupBy({ by: ["kind", "status"], where: { userId: user.id, createdAt: { gte: from } }, _count: true }),
    db.token.count({ where: { creatorId: user.id, createdAt: { gte: from } } }),
    db.$queryRaw<{ mint: string; n: bigint }[]>`
      select mint, count(*) as n from (select "inputMint" as mint from "TradingHistory" where "userId" = ${user.id} and "createdAt" >= ${from}
        union all select "outputMint" from "TradingHistory" where "userId" = ${user.id} and "createdAt" >= ${from}) m group by mint order by n desc limit 8`,
  ]);
  const byDay = new Map(daily.map((d) => [d.day.toISOString().slice(0, 10), { count: Number(d.n), usd: d.usd ? Number(d.usd) : 0 }]));
  const series: { day: string; count: number; usd: number }[] = [];
  for (let d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())); d <= new Date(); d = new Date(d.getTime() + 86400_000)) {
    const k = d.toISOString().slice(0, 10); series.push({ day: k, ...(byDay.get(k) ?? { count: 0, usd: 0 }) });
  }
  const info = topMints.length ? await getTokensByIds(topMints.map((m) => m.mint)).catch(() => []) : [];
  const sym = Object.fromEntries(info.map((t) => [t.id, t.symbol]));
  return ok(serialize({
    days: q.days, series,
    trades: totals._count, usdVolume: totals._sum.usdValue ? Number(totals._sum.usdValue) : 0,
    tokensCreated: created,
    transactions: txs.map((t) => ({ kind: t.kind, status: t.status, count: t._count })),
    topTokens: topMints.map((m) => ({ mint: m.mint, symbol: sym[m.mint] ?? null, count: Number(m.n) })),
  }));
});
