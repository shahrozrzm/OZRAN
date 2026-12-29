import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { zText } from "@/lib/server/validators";

async function own(userId: string, id: string) {
  const w = await db.watchedWallet.findFirst({ where: { id, userId } });
  if (!w) throw Errors.notFound("Watched wallet");
  return w;
}

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireUser();
  const w = await own(user.id, (await params).id);
  const b = await parseJson(req, z.object({ label: zText(48).pipe(z.string().min(1)).optional(), notify: z.boolean().optional() }));
  return ok({ wallet: await db.watchedWallet.update({ where: { id: w.id }, data: b }) });
});

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const w = await own(user.id, (await params).id);
  await db.watchedWallet.delete({ where: { id: w.id } });
  return ok({ removed: true });
});
