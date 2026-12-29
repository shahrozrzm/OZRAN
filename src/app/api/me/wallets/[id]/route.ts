import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { requireUser } from "@/lib/server/session";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { zText } from "@/lib/server/validators";

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireUser();
  await limitAccountWrites(user.id);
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
  await limitAccountWrites(user.id);
  const { id } = await params;
  // Locked: two wallets removed in the same instant would each count the other one, and leave no way to sign in (BUG-042).
  const w = await withUserLock(user.id, async (tx) => {
    const own = await tx.wallet.findFirst({ where: { id, userId: user.id } });
    if (!own) throw Errors.notFound("Wallet");
    const others = await tx.wallet.count({ where: { userId: user.id, NOT: { id } } });
    const google = await tx.account.count({ where: { userId: user.id } });
    if (others === 0 && google === 0) throw Errors.badRequest("This is your only sign-in method. Link Google or another wallet first.");
    await tx.wallet.delete({ where: { id } });
    if (own.isDefault && others > 0) {
      const next = await tx.wallet.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
      if (next) await tx.wallet.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return own;
  });
  await audit({ action: "user.wallet_unlinked", category: "user", actorId: user.id, meta: { address: w.address } });
  // The owner hears of it even when somebody else did it from an open session.
  await notify(user.id, "SECURITY_ALERT", { title: "notifications.walletUnlinked.title", body: "notifications.walletUnlinked.body", data: { address: w.address }, href: "/app/settings?tab=security" });
  return ok({ removed: true });
});
