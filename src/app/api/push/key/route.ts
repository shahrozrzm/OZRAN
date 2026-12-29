import { ok, route } from "@/lib/server/api";
import { serverEnv } from "@/lib/env";

/** The VAPID public key browsers subscribe with, or null when push is not configured on this deployment. */
export const GET = route(async () => ok({ publicKey: serverEnv().vapidPublicKey || null }));
