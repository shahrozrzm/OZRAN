import { z } from "zod";
import { db } from "@/lib/server/db";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { claimAppLink } from "@/lib/server/app-link";
import { createSession } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

const Body = z.object({ secret: z.string().min(40).max(50).regex(/^[1-9A-HJ-NP-Za-km-z]+$/) });

/** The home-screen app asks whether its sign-in was finished in Safari; if so, it gets its own session. */
export const POST = route(async (req) => {
  const ip = clientIp(req);
  await enforceRateLimit(`app-link:${ip}`, 40, 60_000);
  const { secret } = await parseJson(req, Body);
  const claim = await claimAppLink(secret, ip);
  if (!("userId" in claim)) return ok({ state: claim.state });
  if (claim.state === "network") {
    await audit({ action: "auth.app_link_refused", category: "security", severity: "warning", actorId: claim.userId, ip });
    return ok({ state: "network" });
  }
  const user = await db.user.findUnique({ where: { id: claim.userId }, select: { status: true } });
  if (!user || user.status === "SUSPENDED" || user.status === "DELETED") throw Errors.forbidden("This account is suspended");
  await createSession(claim.userId, "wallet");
  await audit({ action: "auth.login", category: "auth", actorId: claim.userId, ip, meta: { method: "wallet", via: "app_link" } });
  return ok({ state: "ready" });
});
