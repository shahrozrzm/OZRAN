import { ok, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser, SESSION_TTL_MS } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

export const GET = route(async () => {
  const { user, session } = await requireUser();
  const sessions = await db.session.findMany({
    where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() }, createdAt: { gt: new Date(Date.now() - SESSION_TTL_MS) } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, method: true, userAgent: true, ipAddress: true, createdAt: true, lastSeenAt: true, expiresAt: true },
  });
  return ok({ sessions: sessions.map((s) => ({ ...s, current: s.id === session.id })) });
});

/** Ends every session except the current one. */
export const DELETE = route(async () => {
  const { user, session } = await requireUser();
  const r = await db.session.updateMany({ where: { userId: user.id, revokedAt: null, NOT: { id: session.id } }, data: { revokedAt: new Date() } });
  if (r.count) await audit({ action: "auth.sessions_revoked_others", category: "security", actorId: user.id, meta: { count: r.count } });
  return ok({ revoked: r.count });
});
