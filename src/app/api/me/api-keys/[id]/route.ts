import { ok, route, clientIp, decodeSegment, Errors } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/db";

/** Revokes one of the caller's keys. Revocation is immediate and permanent. */
export const DELETE = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { user } = await requireUser();
  const id = decodeSegment((await params).id);
  const r = await db.apiKey.updateMany({ where: { id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!r.count) throw Errors.notFound("API key");
  await audit({ action: "user.api_key.revoked", category: "security", actorId: user.id, targetType: "ApiKey", targetId: id, ip: clientIp(req) });
  return ok({ revoked: true });
});
