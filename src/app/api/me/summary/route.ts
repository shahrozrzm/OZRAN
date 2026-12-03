import { ok, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

export const GET = route(async () => {
  const { user } = await requireUser();
  const [tokens, projects, vaults, trades, unread] = await Promise.all([
    db.token.count({ where: { creatorId: user.id } }),
    db.project.count({ where: { ownerId: user.id } }),
    db.vault.count({ where: { OR: [{ createdById: user.id }, { members: { some: { userId: user.id } } }] } }),
    db.tradingHistory.count({ where: { userId: user.id } }),
    db.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);
  return ok({ tokens, projects, vaults, trades, unread });
});
