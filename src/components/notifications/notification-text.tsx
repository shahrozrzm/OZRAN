"use client";
import { useTranslations } from "next-intl";
import { notificationText, notificationVars } from "@/lib/notification-text";

export type NotificationRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
};

/** Titles/bodies are message keys (e.g. "notifications.tokenCreated.title") rendered in the reader's language. */
export function NotificationText({ n }: { n: NotificationRow }) {
  const t = useTranslations();
  const vars = notificationVars(t, n.data);
  const tr = (key: string) => notificationText(t, key, vars);
  return (
    <>
      <span className="block text-sm font-medium text-fg">{tr(n.title)}</span>
      <span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{tr(n.body)}</span>
    </>
  );
}
