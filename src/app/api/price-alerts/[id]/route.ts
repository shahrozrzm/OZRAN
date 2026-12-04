import { ok, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const r = await db.priceAlert.deleteMany({ where: { id, userId: user.id } });
  if (!r.count) throw Errors.notFound("Alert");
  return ok({ deleted: true });
});
