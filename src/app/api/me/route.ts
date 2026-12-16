import { z } from "zod";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser, destroyCurrentSession } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { publicUser } from "@/lib/server/users";

export const GET = route(async () => {
  const ctx = await requireUser();
  const accounts = await db.account.findMany({ where: { userId: ctx.user.id }, select: { provider: true, email: true, createdAt: true } });
  return ok(serialize({ user: publicUser(ctx.user, ctx.permissions), accounts, role: ctx.user.adminRole?.name ?? null }));
});

/**
 * Account deletion: personal data is removed or anonymised. On-chain artefacts (tokens, transactions)
 * are public and immutable; their database rows are detached from the account, not deleted.
 */
export const DELETE = route(async (req) => {
  const { user } = await requireUser();
  const { confirm } = await parseJson(req, z.object({ confirm: z.string() }));
  if (confirm !== "DELETE") throw Errors.badRequest('Type "DELETE" to confirm');
  await db.$transaction([
    db.session.deleteMany({ where: { userId: user.id } }),
    db.account.deleteMany({ where: { userId: user.id } }),
    db.wallet.deleteMany({ where: { userId: user.id } }),
    db.notification.deleteMany({ where: { userId: user.id } }),
    db.watchedWallet.deleteMany({ where: { userId: user.id } }),
    db.watchlist.deleteMany({ where: { userId: user.id } }),
    db.apiKey.deleteMany({ where: { userId: user.id } }),
    db.webhookEndpoint.deleteMany({ where: { userId: user.id } }),
    db.referralCode.deleteMany({ where: { userId: user.id } }),
    db.userProfile.deleteMany({ where: { userId: user.id } }),
    db.token.updateMany({ where: { creatorId: user.id }, data: { creatorId: null } }),
    db.user.update({ where: { id: user.id }, data: { status: "DELETED", email: null, username: null, adminRoleId: null } }),
  ]);
  await audit({ action: "user.account_deleted", category: "user", severity: "warning", actorId: user.id });
  await destroyCurrentSession();
  return ok({ deleted: true });
});
