import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireActiveUser, requireUser } from "@/lib/server/session";
import { serializeFollow, zFollowSettings } from "@/lib/copy-trade/follow";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const raw: unknown = await req.clone().json().catch(() => null);
  // Turning a follow off stays open to a restricted account; turning it on or changing its sizing does not.
  const onlyStops = !!raw && typeof raw === "object" && Object.keys(raw).length > 0 && Object.entries(raw).every(([k, v]) => k === "enabled" && v === false);
  const { user } = onlyStops ? await requireUser() : await requireActiveUser();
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
