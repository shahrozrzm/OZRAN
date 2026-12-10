import "server-only";
import { db } from "./db";
import { serverEnv } from "@/lib/env";
import { pushToUser } from "./web-push";
import type { NotificationType, Prisma } from "@/generated/prisma/client";

/**
 * Notification titles/bodies are i18n message keys (e.g. "notifications.tokenCreated.title")
 * rendered in the reader's language; `data` carries interpolation values.
 */
const PREF: Partial<Record<NotificationType, keyof PrefFlags>> = {
  PRICE_ALERT: "notifyPriceAlerts",
  WALLET_ACTIVITY: "notifyWalletActivity",
  PROJECT_UPDATE: "notifyProjectUpdates",
  NEW_LAUNCH: "notifyLaunchpad",
  LAUNCH_ENDING: "notifyLaunchpad",
  CLAIM_AVAILABLE: "notifyLaunchpad",
  TX_CONFIRMED: "notifyTxStatus",
  TX_FAILED: "notifyTxStatus",
  TOKEN_CREATED: "notifyTxStatus",
  SECURITY_ALERT: "notifySecurity",
  COPY_TRADE: "notifyTxStatus",
};
type PrefFlags = {
  notifyPriceAlerts: boolean;
  notifyWalletActivity: boolean;
  notifyProjectUpdates: boolean;
  notifyLaunchpad: boolean;
  notifyTxStatus: boolean;
  notifySecurity: boolean;
};

export async function notify(
  userId: string,
  type: NotificationType,
  n: { title: string; body: string; href?: string; data?: Prisma.InputJsonValue },
  opts: { always?: boolean } = {},
) {
  const settings = await db.userSettings.findUnique({ where: { userId } });
  const prefKey = PREF[type];
  // `always`: safety notices the user must see whatever their preferences (e.g. their copy bot was stopped).
  if (!opts.always && settings && prefKey && settings[prefKey] === false) return null;
  const created = await db.notification.create({ data: { userId, type, title: n.title, body: n.body, href: n.href, data: n.data } });
  if (settings?.emailNotifications) void sendEmail(userId, type).catch((e) => console.error("[notify] email failed", e));
  await pushToUser(userId); // bounded and never throws; the in-app notification above is the record
  return created;
}

async function sendEmail(userId: string, type: NotificationType) {
  const env = serverEnv();
  if (!env.resendApiKey || !env.emailFrom) return; // email not configured
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.emailFrom,
      to: user.email,
      subject: `OZRAN — ${type.replaceAll("_", " ").toLowerCase()}`,
      text: `You have a new ${type.replaceAll("_", " ").toLowerCase()} notification. Open ${env.appUrl}/app/notifications to view it.`,
    }),
  });
}

/**
 * Announce something (e.g. a newly approved launch) to every user who has that notification type turned on.
 * Users with no settings row use the defaults (on). Bounded per call; the owner is excluded.
 */
export async function broadcast(
  type: NotificationType,
  n: { title: string; body: string; href?: string; data?: Prisma.InputJsonValue },
  opts: { excludeUserId?: string; limit?: number } = {},
) {
  const prefKey = PREF[type];
  const users = await db.user.findMany({
    where: {
      status: "ACTIVE",
      ...(opts.excludeUserId ? { id: { not: opts.excludeUserId } } : {}),
      ...(prefKey ? { OR: [{ settings: null }, { settings: { [prefKey]: true } }] } : {}),
    },
    select: { id: true },
    take: opts.limit ?? 10_000,
  });
  for (let i = 0; i < users.length; i += 1000) {
    await db.notification.createMany({ data: users.slice(i, i + 1000).map((u) => ({ userId: u.id, type, title: n.title, body: n.body, href: n.href, data: n.data })) });
  }
  return users.length;
}
