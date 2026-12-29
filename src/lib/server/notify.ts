import "server-only";
import { db } from "./db";
import { serverEnv } from "@/lib/env";
import { pushToUser } from "./web-push";
import { inBackground } from "./background";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { notificationText, notificationVars } from "@/lib/notification-text";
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
  if (settings?.emailNotifications) inBackground("notify-email", sendEmail(userId, settings.locale, n));
  await pushToUser(userId); // bounded and never throws; the in-app notification above is the record
  return created;
}

/** The notification itself, in the language chosen in the user's settings. */
async function sendEmail(userId: string, settingsLocale: string, n: { title: string; body: string; href?: string; data?: Prisma.InputJsonValue }) {
  const env = serverEnv();
  if (!env.resendApiKey || !env.emailFrom) return; // email not configured
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email) return;
  const locale = hasLocale(routing.locales, settingsLocale) ? settingsLocale : routing.defaultLocale;
  const t = await getTranslations({ locale });
  const vars = notificationVars(t, n.data as Record<string, unknown> | undefined);
  const path = n.href?.startsWith("/") && !n.href.startsWith("//") ? n.href : "/app/notifications";
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.emailFrom,
      to: user.email,
      subject: `OZRAN — ${notificationText(t, n.title, vars)}`,
      text: `${notificationText(t, n.body, vars)}\n\n${t("notifications.emailMore")} ${env.appUrl}${locale === routing.defaultLocale ? "" : `/${locale}`}${path}`,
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
