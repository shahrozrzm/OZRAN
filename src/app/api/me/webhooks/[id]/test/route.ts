import { ok, route, decodeSegment } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { sendTest } from "@/lib/server/webhooks";
import { ownEndpoint } from "@/lib/server/webhook-routes";

/** Sends a signed webhook.test event now and reports the receiver's HTTP status. */
export const POST = route(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const { user } = await requireActiveUser();
  await enforceRateLimit(`webhook-test:${user.id}`, 10, 60_000);
  const ep = await ownEndpoint(user.id, decodeSegment((await params).id));
  return ok(await sendTest(ep));
});
