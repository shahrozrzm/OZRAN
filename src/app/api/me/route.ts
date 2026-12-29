import { z } from "zod";
import { ok, parseJson, route, Errors, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser, destroyCurrentSession } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { publicUser } from "@/lib/server/users";
import { removeAccountData } from "@/lib/server/account-deletion";

export const GET = route(async () => {
  const ctx = await requireUser();
  const accounts = await db.account.findMany({ where: { userId: ctx.user.id }, select: { provider: true, email: true, createdAt: true } });
  return ok(serialize({ user: publicUser(ctx.user, ctx.permissions), accounts, role: ctx.user.adminRole?.name ?? null }));
});

/**
 * Account deletion. What is removed, what only loses its link to the account and what stays is listed in
 * account-deletion.ts, and said to the user in the settings and in the privacy policy.
 */
export const DELETE = route(async (req) => {
  const { user } = await requireUser();
  const { confirm } = await parseJson(req, z.object({ confirm: z.string() }));
  if (confirm !== "DELETE") throw Errors.badRequest('Type "DELETE" to confirm');
  await removeAccountData([user.id]);
  await audit({ action: "user.account_deleted", category: "user", severity: "warning", actorId: user.id });
  await destroyCurrentSession();
  return ok({ deleted: true });
});
