import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

/** The signed-in user's created tokens and their creation attempts (drafts, pending, failed). */
export const GET = route(async () => {
  const { user } = await requireUser();
  const [tokens, creations] = await Promise.all([
    db.token.findMany({ where: { creatorId: user.id }, include: { metadata: { omit: { removedContent: true } } }, orderBy: { createdAt: "desc" } }),
    db.tokenCreation.findMany({ where: { userId: user.id, status: { not: "CONFIRMED" }, OR: [{ status: { not: "PREPARED" } }, { createdAt: { gt: new Date(Date.now() - 3600_000) } }] }, include: { metadata: { omit: { removedContent: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return ok(serialize({ tokens, creations }));
});
