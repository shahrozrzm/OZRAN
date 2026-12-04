import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { serializeFollow, zFollowSettings } from "@/lib/copy-trade/follow";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const b = await parseJson(req, zFollowSettings.partial());
  const existing = await db.copyFollow.findFirst({ where: { id, userId: user.id } });
  if (!existing) throw Errors.notFound("Followed wallet");
  return ok({ follow: serializeFollow(await db.copyFollow.update({ where: { id }, data: b })) });
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const r = await db.copyFollow.deleteMany({ where: { id, userId: user.id } });
  if (!r.count) throw Errors.notFound("Followed wallet");
  return ok({ deleted: true });
});
