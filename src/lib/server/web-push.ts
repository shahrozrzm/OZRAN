import "server-only";
import { db } from "./db";
import { serverEnv } from "@/lib/env";
import { importVapidKey, isAllowedPushEndpoint, vapidAuthorization } from "@/lib/push/vapid";

let keyCache: { pub: string; key: Promise<CryptoKey> } | null = null;

export const pushConfigured = () => {
  const e = serverEnv();
  return !!(e.vapidPublicKey && e.vapidPrivateKey);
};

/**
 * Wakes the user's subscribed devices. Bounded (10 devices, 4 s each) and never throws: a push is a courtesy on top
 * of the in-app notification, which is already saved. Subscriptions the push service reports as gone are deleted.
 */
export async function pushToUser(userId: string) {
  const env = serverEnv();
  if (!env.vapidPublicKey || !env.vapidPrivateKey) return { sent: 0 };
  try {
    if (keyCache?.pub !== env.vapidPublicKey) {
      const entry = { pub: env.vapidPublicKey, key: importVapidKey(env.vapidPublicKey, env.vapidPrivateKey) };
      keyCache = entry;
      // A failed import is not kept: otherwise every later push in this instance fails without trying again.
      entry.key.catch(() => { if (keyCache === entry) keyCache = null; });
    }
    const key = await keyCache.key;
    const subs = await db.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 10 });
    const subject = env.appUrl.startsWith("https://") ? env.appUrl : "mailto:security@ozran.invalid";
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      if (!isAllowedPushEndpoint(s.endpoint)) return void (await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {}));
      try {
        const res = await fetch(s.endpoint, {
          method: "POST",
          headers: { Authorization: await vapidAuthorization(s.endpoint, key, env.vapidPublicKey, subject), TTL: "86400", Urgency: "normal" },
          signal: AbortSignal.timeout(4000),
        });
        if (res.status === 404 || res.status === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else if (res.ok) { sent++; await db.pushSubscription.update({ where: { id: s.id }, data: { lastOkAt: new Date() } }).catch(() => {}); }
        else console.error("[push] service answered", res.status);
      } catch (e) {
        console.error("[push] send failed", (e as Error).message);
      }
    }));
    return { sent };
  } catch (e) {
    console.error("[push] failed", (e as Error).message);
    return { sent: 0 };
  }
}
