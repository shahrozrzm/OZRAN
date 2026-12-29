import { ok, route } from "@/lib/server/api";
import { destroyCurrentSession, getSession } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

export const POST = route(async () => {
  const ctx = await getSession();
  await destroyCurrentSession();
  if (ctx) await audit({ action: "auth.logout", category: "auth", actorId: ctx.user.id });
  return ok({ loggedOut: true });
});
