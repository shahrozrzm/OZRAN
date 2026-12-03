"use client";
import { useTranslations } from "next-intl";
import { shortAddress } from "@/lib/utils";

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
  const vars = Object.fromEntries(
    Object.entries(n.data ?? {}).map(([k, v]) => [k, typeof v === "string" && v.length > 32 && k.toLowerCase().includes("address") ? shortAddress(v) : String(v ?? "")]),
  );
  const tr = (key: string) => (key.startsWith("notifications.") && t.has(key) ? t(key, vars) : key);
  return (
    <>
      <span className="block text-sm font-medium text-fg">{tr(n.title)}</span>
      <span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{tr(n.body)}</span>
    </>
  );
}
