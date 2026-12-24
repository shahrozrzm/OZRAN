"use client";
import { useTranslations } from "next-intl";
import { ArrowUpRight, Code2, Globe, Link2, MessagesSquare } from "lucide-react";
import { TelegramIcon, XIcon } from "@/components/brand/social-links";
import { useApi } from "@/lib/client/use-fetch";
import { EXTRA_LINK_KINDS, OFFICIAL_LINKS, cleanExtraLink, type ExtraLinks } from "@/lib/site-content";

const MAIN = [
  { key: "x", icon: XIcon, handle: "@THEOZRAN" },
  { key: "telegram", icon: TelegramIcon, handle: "t.me/OZRANOfficial" },
  { key: "website", icon: Globe, handle: new URL(OFFICIAL_LINKS.website).hostname },
  { key: "github", icon: Code2, handle: "shahrozrzm/OZRAN" },
] as const;

/** The official links come from the code. Extra links are added by administrators; if they cannot be read, the official ones stay. */
export function OfficialLinks() {
  const t = useTranslations("official");
  const { data } = useApi<{ extra: ExtraLinks }>("/api/platform/community-links");
  const extra = EXTRA_LINK_KINDS.flatMap((k) => { const url = data?.extra[k] && cleanExtraLink(k, data.extra[k]); return url ? [{ key: k, url }] : []; });
  const row = (key: string, url: string, Icon: React.ComponentType<{ className?: string }>, handle: string) => (
    <li key={key}>
      <a href={url} target="_blank" rel="noopener noreferrer" data-testid={`official-${key}`} className="card group flex h-full items-center gap-4 p-4 transition-colors hover:border-border-strong">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-surface-2 text-accent"><Icon className="size-5" /></span>
        <span className="min-w-0 flex-1"><span className="block font-medium">{t(`links.${key}`)}</span><span className="block truncate text-xs text-fg-muted" dir="ltr">{handle}</span></span>
        <ArrowUpRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:-translate-y-0.5 group-hover:text-fg rtl:-scale-x-100" aria-hidden />
      </a>
    </li>
  );
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="official-links">
      {MAIN.map((l) => row(l.key, OFFICIAL_LINKS[l.key], l.icon, l.handle))}
      {extra.map((l) => row(l.key, l.url, l.key === "telegramGroup" ? TelegramIcon : l.key === "discord" ? MessagesSquare : Link2, new URL(l.url).hostname + new URL(l.url).pathname))}
    </ul>
  );
}
