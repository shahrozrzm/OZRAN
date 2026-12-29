import { ok, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { pnlForUser } from "@/lib/server/pnl";

/** The signed-in user's profit and loss in SOL, from OZRAN's verified trade records (src/lib/server/pnl.ts). */
export const GET = route(async () => {
  const { user } = await requireUser();
  await enforceRateLimit(`pnl:${user.id}`, 30, 60_000);
  return ok(await pnlForUser(user.id));
});
