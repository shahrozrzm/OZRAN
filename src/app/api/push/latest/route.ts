import { getTranslations } from "next-intl/server";
import { ok, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { routing } from "@/i18n/routing";
import { shortAddress } from "@/lib/utils";

/**
 * Called by the service worker when a push arrives: the newest unread notification, rendered in the user's language.
 * Pushes carry no payload, so this is the only place the text travels, over the user's own signed-in session.
 */
export const GET = route(async () => {
  const { user } = await requireUser();
  const n = await db.notification.findFirst({ where: { userId: user.id, readAt: null, createdAt: { gt: new Date(Date.now() - 24 * 3600_000) } }, orderBy: { createdAt: "desc" } });
  if (!n) return ok({ notification: null });
  const settings = await db.userSettings.findUnique({ where: { userId: user.id }, select: { locale: true } });
  const locale = (routing.locales as readonly string[]).includes(settings?.locale ?? "") ? settings!.locale : routing.defaultLocale;
  const t = await getTranslations({ locale });
  const vars = Object.fromEntries(Object.entries((n.data ?? {}) as Record<string, unknown>).map(([k, v]) => [k, typeof v === "string" && v.length > 32 && k.toLowerCase().includes("address") ? shortAddress(v) : String(v ?? "")]));
  const tr = (key: string) => (key.startsWith("notifications.") && t.has(key) ? t(key, vars) : key);
  const prefix = locale === routing.defaultLocale ? "" : `/${locale}`;
  const href = n.href && n.href.startsWith("/") && !n.href.startsWith("//") ? `${prefix}${n.href}` : `${prefix}/app/notifications`;
  return ok({ notification: { id: n.id, title: tr(n.title), body: tr(n.body), href } });
});
