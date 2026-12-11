import { ok, route, clientIp, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { getSession } from "@/lib/server/session";
import { phase } from "@/lib/governance/message";

/** Public: polls with live tallies. Signed-in users also see which option they voted for. */
export const GET = route(async (req) => {
  await enforceRateLimit(`gov:${clientIp(req)}`, 60, 60_000);
  const ctx = await getSession().catch(() => null);
  const rows = await db.govProposal.findMany({ orderBy: { startsAt: "desc" }, take: 50 });
  const tallies = await db.govVote.groupBy({ by: ["proposalId", "option"], _count: { _all: true }, where: { proposalId: { in: rows.map((r) => r.id) } } });
  const mine = ctx ? await db.govVote.findMany({ where: { userId: ctx.user.id, proposalId: { in: rows.map((r) => r.id) } }, select: { proposalId: true, option: true, wallet: true } }) : [];
  return ok(serialize({
    items: rows.map((r) => ({
      id: r.id, title: r.title, description: r.description, options: r.options, startsAt: r.startsAt, endsAt: r.endsAt, phase: phase(r),
      tally: r.options.map((_, i) => tallies.find((x) => x.proposalId === r.id && x.option === i)?._count._all ?? 0),
      myVote: mine.find((m) => m.proposalId === r.id) ?? null,
    })),
  }));
});
