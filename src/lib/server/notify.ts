import "server-only";
import { db } from "./db";
import { serverEnv } from "@/lib/env";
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
) {
  const settings = await db.userSettings.findUnique({ where: { userId } });
  const prefKey = PREF[type];
  if (settings && prefKey && settings[prefKey] === false) return null;
  const created = await db.notification.create({ data: { userId, type, title: n.title, body: n.body, href: n.href, data: n.data } });
  if (settings?.emailNotifications) void sendEmail(userId, type).catch((e) => console.error("[notify] email failed", e));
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
