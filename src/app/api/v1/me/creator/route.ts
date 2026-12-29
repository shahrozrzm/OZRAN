import { ok, route, serialize } from "@/lib/server/api";
import { requireApiKey } from "@/lib/server/api-keys";
import { creatorStudio } from "@/lib/server/creator-studio";

/** Developer API: the key owner's tokens, curves, projects, locks and indexed fees (scope creator:read). */
export const GET = route(async (req) => {
  const { userId } = await requireApiKey(req, "creator:read");
  return ok(serialize(await creatorStudio(userId)));
});
