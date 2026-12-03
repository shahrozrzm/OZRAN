import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

export const GET = route(async () => {
  const { user } = await requireUser();
  const [tokens, projects, trades, audits] = await Promise.all([
    db.token.findMany({ where: { creatorId: user.id }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, mint: true, symbol: true, name: true, network: true, createdAt: true } }),
    db.project.findMany({ where: { ownerId: user.id }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, slug: true, name: true, status: true, createdAt: true } }),
    db.tradingHistory.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.auditLog.findMany({ where: { actorId: user.id, category: { in: ["auth", "user", "tx"] } }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, action: true, createdAt: true, meta: true } }),
  ]);
  return ok(serialize({ tokens, projects, trades, activity: audits }));
});
