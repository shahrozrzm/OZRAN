import { z } from "zod";
import { ok, parseJson, route, serialize, clientIp } from "@/lib/server/api";
import { requireActiveUser, requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { API_SCOPES, createApiKey, listApiKeys } from "@/lib/server/api-keys";

/** Keys are managed only with a signed-in session (an API key cannot create or revoke keys). */
export const GET = route(async () => {
  const { user } = await requireUser();
  return ok(serialize({ keys: await listApiKeys(user.id), scopes: API_SCOPES }));
});

export const POST = route(async (req) => {
  const { user } = await requireActiveUser();
  await enforceRateLimit(`apikey-create:${user.id}`, 10, 3_600_000);
  const body = await parseJson(req, z.object({
    name: z.string().trim().min(1).max(60),
    scopes: z.array(z.enum(API_SCOPES)).min(1).max(API_SCOPES.length),
    expiresInDays: z.number().int().min(1).max(365).optional(),
  }));
  const key = await createApiKey(user.id, body);
  await audit({ action: "user.api_key.created", category: "security", actorId: user.id, targetType: "ApiKey", targetId: key.id, ip: clientIp(req), meta: { scopes: key.scopes, prefix: key.prefix } });
  await notify(user.id, "SECURITY_ALERT", { title: "notifications.apiKeyCreated.title", body: "notifications.apiKeyCreated.body", data: { name: key.name }, href: "/app/settings" });
  // The full key is returned only here, once.
  return ok(serialize({ key }), { status: 201 });
});
