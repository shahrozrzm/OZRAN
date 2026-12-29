"use client";
import { useFormatter, useTranslations, useLocale } from "next-intl";
import { Bell } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownTrigger } from "@/components/ui/dropdown";
import { useAuth } from "@/components/providers/auth-provider";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { attempt } from "@/lib/client/attempt";
import { NotificationText, type NotificationRow } from "@/components/notifications/notification-text";
import { timeAgo } from "@/lib/utils";

export function NotificationBell() {
  const t = useTranslations("notifications");
  const locale = useLocale();
  const { user } = useAuth();
  const { data, error, refresh } = useApi<{ items: NotificationRow[]; unread: number }>(user ? "/api/notifications?limit=8" : null, { refreshMs: 30_000 });
  const unread = data?.unread ?? 0;
  const format = useFormatter();
  // The badge and the button's name show the same text, in the same digits, so the visible count is part of the name (WCAG 2.5.3).
  const count = unread > 99 ? `${format.number(99)}+` : format.number(unread);

  return (
    <Dropdown onOpenChange={(o) => o && user && void refresh()}>
      <DropdownTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("bellLabel", { n: unread, count })} className="relative">
          <Bell />
          <AnimatePresence>
            {unread > 0 && (
              <motion.span aria-hidden initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} data-testid="bell-badge" className="absolute end-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-accent-fg">
                {count}
              </motion.span>
            )}
          </AnimatePresence>
        </Button>
      </DropdownTrigger>
      <DropdownContent className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="font-medium">{t("title")}</p>
          {unread > 0 && (
            <button className="text-xs text-accent hover:underline" onClick={() => attempt(async () => { await api("/api/notifications", { method: "PATCH", json: { all: true } }); void refresh(); })}>
              {t("markAllRead")}
            </button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto scrollbar-thin">
          {error ? <p role="alert" className="px-4 py-10 text-center text-sm text-fg-muted">{error.message}</p> : !user || !data?.items.length ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium">{t("empty")}</p>
              <p className="mt-1 text-xs text-fg-muted">{t("emptyDesc")}</p>
            </div>
          ) : (
            data.items.map((n) => (
              <Link key={n.id} href={n.href ?? "/app/notifications"} className="flex gap-3 border-b border-border px-4 py-3 last:border-0 hover:bg-surface-2">
                <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-accent"}`} />
                <span className="min-w-0 flex-1">
                  <NotificationText n={n} />
                  <span className="mt-1 block text-[11px] text-fg-subtle">{timeAgo(n.createdAt, locale)}</span>
                </span>
              </Link>
            ))
          )}
        </div>
        <Link href="/app/notifications" className="block border-t border-border px-4 py-2.5 text-center text-xs text-fg-muted hover:text-fg">{t("viewAll")}</Link>
      </DropdownContent>
    </Dropdown>
  );
}
