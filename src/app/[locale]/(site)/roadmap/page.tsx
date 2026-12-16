import { getTranslations, setRequestLocale } from "next-intl/server";
import { ExternalLink, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import { STATUS_META } from "@/components/roadmap/status";
import { DOCS_BASE, ROADMAP, ROADMAP_REVIEWED, ROADMAP_STATUSES, roadmapCounts, type RoadmapStatus } from "@/lib/roadmap";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "roadmap" });
  return { title: t("title"), description: t("description") };
}

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ status?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("roadmap");
  const raw = (await searchParams).status;
  const active = (ROADMAP_STATUSES as readonly string[]).includes(raw ?? "") ? (raw as RoadmapStatus) : null;
  const counts = roadmapCounts();
  const items = active ? ROADMAP.filter((i) => i.status === active) : ROADMAP;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${ROADMAP_REVIEWED}T00:00:00Z`));
  const chip = "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  return (
    <div className="mx-auto max-w-6xl px-5 pb-16 pt-28">
      <h1 className="font-display text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] hyphens-auto">{t("title")}</h1>
      <p className="mt-3 max-w-3xl text-lg text-fg-muted">{t("description")}</p>
      <div className="mt-6 flex max-w-3xl gap-3 rounded-xl border border-border bg-surface p-4 text-sm text-fg-muted" data-testid="roadmap-honesty">
        <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <div><p>{t("honesty")}</p><p className="mt-1 text-xs text-fg-subtle">{t("reviewed", { date })}</p></div>
      </div>

      <nav aria-label={t("filter")} className="mt-8">
        <ul className="flex flex-wrap gap-2" data-testid="roadmap-filter">
          <li><Link href="/roadmap" scroll={false} aria-current={!active ? "page" : undefined} className={cn(chip, !active ? "border-accent bg-accent/10 text-fg" : "border-border text-fg-muted hover:text-fg")}>{t("all")} <span className="tabular-nums text-fg-subtle">{ROADMAP.length}</span></Link></li>
          {ROADMAP_STATUSES.map((s) => {
            const { icon: I } = STATUS_META[s];
            return (
              <li key={s}>
                <Link href={`/roadmap?status=${s}`} scroll={false} aria-current={active === s ? "page" : undefined} title={t(`statusHint.${s}`)} data-status={s}
                  className={cn(chip, active === s ? "border-accent bg-accent/10 text-fg" : "border-border text-fg-muted hover:text-fg")}>
                  <I className="size-3.5" aria-hidden /> {t(`status.${s}`)} <span className="tabular-nums text-fg-subtle">{counts[s]}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {active && <p className="mt-3 text-sm text-fg-muted">{t(`statusHint.${active}`)}</p>}
      <p className="sr-only" aria-live="polite">{t("count", { n: items.length })}</p>

      {items.length === 0 ? <p className="mt-10 text-fg-muted">{t("empty")}</p> : (
        <ul className="mt-8 grid gap-4 lg:grid-cols-2" data-testid="roadmap-items">
          {items.map((it) => {
            const { icon: I, tone } = STATUS_META[it.status];
            return (
              <li key={it.key} id={it.key} className="card flex scroll-mt-28 flex-col p-5" data-testid="roadmap-item" data-key={it.key} data-status={it.status}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold [overflow-wrap:anywhere]">{t(`items.${it.key}.title`)}</h2>
                  <Badge tone={tone} className="whitespace-normal"><I aria-hidden /> {t(`status.${it.status}`)}</Badge>
                </div>
                <p className="mt-2 text-fg-muted">{t(`items.${it.key}.description`)}</p>
                <dl className="mt-4 grid gap-3 text-sm">
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.done")}</dt><dd className="mt-0.5">{t(`items.${it.key}.done`)}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.remaining")}</dt><dd className="mt-0.5">{t(`items.${it.key}.remaining`)}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.deps")}</dt>
                    <dd className="mt-0.5">{it.deps.length ? (
                      <span className="flex flex-wrap gap-x-3 gap-y-1">{it.deps.map((d) => <Link key={d} href={`/roadmap#${d}`} className="inline-flex min-h-6 items-center text-accent underline-offset-2 hover:underline">{t(`items.${d}.title`)}</Link>)}</span>
                    ) : t("fields.none")}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.verify")}</dt>
                    <dd className="mt-1 flex flex-wrap gap-1.5">{it.verify.map((v) => <Badge key={v} className="whitespace-normal">{t(`verify.${v}`)}</Badge>)}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.docs")}</dt>
                    <dd className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1" dir="ltr">{it.docs.map((d) => (
                      <a key={d} href={DOCS_BASE + d} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center gap-1 font-mono text-xs text-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]">{d}<ExternalLink className="size-3" aria-hidden /></a>
                    ))}</dd></div>
                </dl>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
