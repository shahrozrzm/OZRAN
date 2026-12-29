import { ok, route, serialize } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { creatorStudio } from "@/lib/server/creator-studio";

/** Creator Studio data for the signed-in user only: their verified wallets decide what is theirs. */
export const GET = route(async () => {
  const { user } = await requireUser();
  await enforceRateLimit(`creator:${user.id}`, 60, 60_000);
  return ok(serialize(await creatorStudio(user.id)));
});
