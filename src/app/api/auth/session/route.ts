import { ok, route } from "@/lib/server/api";
import { getSession } from "@/lib/server/session";
import { publicUser } from "@/lib/server/users";
import { serialize } from "@/lib/server/api";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const ctx = await getSession();
  if (!ctx) return ok({ user: null });
  return ok(serialize({ user: publicUser(ctx.user, ctx.permissions), method: ctx.session.method }));
});
