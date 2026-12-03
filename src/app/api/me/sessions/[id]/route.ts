import { ok, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser, destroyCurrentSession } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user, session } = await requireUser();
  const { id } = await params;
  const target = await db.session.findFirst({ where: { id, userId: user.id, revokedAt: null } });
  if (!target) throw Errors.notFound("Session");
  if (target.id === session.id) await destroyCurrentSession();
  else await db.session.update({ where: { id }, data: { revokedAt: new Date() } });
  await audit({ action: "auth.session_revoked", category: "security", actorId: user.id, targetType: "session", targetId: id });
  return ok({ revoked: true, current: target.id === session.id });
});
