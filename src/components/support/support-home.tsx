"use client";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Activity, BookOpen, HelpCircle, MessagesSquare, ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { RequireAuth } from "@/components/auth/require-auth";
import { HelpSearch } from "@/components/site/help-search";
import type { HelpEntry } from "@/lib/help-search";
import { SupportCenter } from "./support";

const PLACES = [
  { k: "faq", href: "/faq", icon: HelpCircle },
  { k: "status", href: "/status", icon: Activity },
  { k: "security", href: "/security", icon: ShieldCheck },
  { k: "community", href: "/community", icon: MessagesSquare },
] as const;

/** Help first (no account needed), then the reader's own tickets. An open ticket gets the whole page. */
export function SupportHome({ entries, guides }: { entries: HelpEntry[]; guides: { slug: string; title: string; summary: string }[] }) {
  const t = useTranslations("help");
  const ticket = useSearchParams().get("ticket");
  if (ticket) return <RequireAuth><SupportCenter /></RequireAuth>;
  return (
    <div className="grid gap-10">
      <section aria-label={t("searchTitle")} className="grid gap-5">
        <div className="max-w-2xl"><HelpSearch entries={entries} /></div>
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {PLACES.map((p) => (
            <li key={p.k}><Link href={p.href} className="card flex h-full items-start gap-3 p-4 transition-colors hover:border-border-strong">
              <p.icon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0"><span className="block text-sm font-medium [overflow-wrap:anywhere]">{t(`places.${p.k}.title`)}</span><span className="mt-0.5 hidden text-xs leading-relaxed text-fg-muted sm:block">{t(`places.${p.k}.body`)}</span></span>
            </Link></li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="help-tickets">
        <h2 id="help-tickets" className="mb-4 font-display text-xl font-semibold">{t("tickets")}</h2>
        <RequireAuth><SupportCenter /></RequireAuth>
      </section>
      <section aria-labelledby="help-guides">
        <h2 id="help-guides" className="mb-4 font-display text-xl font-semibold">{t("guides")}</h2>
        <ul className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3" data-testid="help-guides">
          {guides.map((g) => (
            <li key={g.slug}><Link href={`/docs/${g.slug}`} className="flex gap-3 border-b border-border py-3.5 hover:text-accent"><BookOpen className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden /><span className="min-w-0"><span className="block text-sm font-medium">{g.title}</span><span className="mt-0.5 block text-xs text-fg-muted">{g.summary}</span></span></Link></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
