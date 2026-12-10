import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/server/session";
import { notify } from "@/lib/server/notify";

/** Sends the signed-in user a test notification (in-app, and to their subscribed devices). */
export const POST = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`push-test:${user.id}:${clientIp(req)}`, 3, 60_000);
  await notify(user.id, "ACCOUNT_UPDATE", { title: "notifications.pushTest.title", body: "notifications.pushTest.body", href: "/app/settings" });
  return ok({ sent: true });
});
