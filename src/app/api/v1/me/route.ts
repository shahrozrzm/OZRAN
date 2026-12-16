import { ok, route, serialize } from "@/lib/server/api";
import { requireApiKey } from "@/lib/server/api-keys";
import { db } from "@/lib/server/db";

/** Developer API: the key owner's public account summary (scope account:read). No email, sessions or settings. */
export const GET = route(async (req) => {
  const { userId } = await requireApiKey(req, "account:read");
  const u = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, username: true, createdAt: true, profile: { select: { displayName: true, verified: true } }, wallets: { select: { address: true, isDefault: true } } },
  });
  return ok(serialize({ id: u.id, username: u.username, displayName: u.profile?.displayName ?? null, verified: !!u.profile?.verified, wallets: u.wallets, createdAt: u.createdAt }));
});
