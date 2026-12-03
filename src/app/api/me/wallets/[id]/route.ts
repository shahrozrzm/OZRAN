import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { zText } from "@/lib/server/validators";

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const w = await db.wallet.findFirst({ where: { id, userId: user.id } });
  if (!w) throw Errors.notFound("Wallet");
  const b = await parseJson(req, z.object({ label: zText(48).optional(), isDefault: z.literal(true).optional() }));
  await db.$transaction([
    ...(b.isDefault ? [db.wallet.updateMany({ where: { userId: user.id }, data: { isDefault: false } })] : []),
    db.wallet.update({ where: { id }, data: { label: b.label ?? w.label, ...(b.isDefault ? { isDefault: true } : {}) } }),
  ]);
  return ok({ updated: true });
});

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const w = await db.wallet.findFirst({ where: { id, userId: user.id } });
  if (!w) throw Errors.notFound("Wallet");
  const others = await db.wallet.count({ where: { userId: user.id, NOT: { id } } });
  const google = await db.account.count({ where: { userId: user.id } });
  if (others === 0 && google === 0) throw Errors.badRequest("This is your only sign-in method. Link Google or another wallet first.");
  await db.wallet.delete({ where: { id } });
  if (w.isDefault && others > 0) {
    const next = await db.wallet.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
    if (next) await db.wallet.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  await audit({ action: "user.wallet_unlinked", category: "user", actorId: user.id, meta: { address: w.address } });
  return ok({ removed: true });
});
