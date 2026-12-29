"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import { STATUS_META } from "@/components/roadmap/status";
import { useRoadmap } from "@/components/roadmap/use-roadmap";
import { commitUrl, DOCS_BASE, doneCount, RELEASES, ROADMAP_CATEGORIES, ROADMAP_HISTORY, ROADMAP_STATUSES, roadmapCounts, type RoadmapCategory, type RoadmapStatus } from "@/lib/roadmap";
import { cn, safeHref } from "@/lib/utils";

const isStatus = (v: string | null): v is RoadmapStatus => !!v && (ROADMAP_STATUSES as readonly string[]).includes(v);
const isCategory = (v: string | null): v is RoadmapCategory => !!v && (ROADMAP_CATEGORIES as readonly string[]).includes(v);
/** The bar's colour for each status; the chips below it carry the same dot, an icon and the name. */
const BAR: Record<RoadmapStatus, string> = { completed: "bg-positive", released: "bg-positive/70", partial: "bg-accent", testing: "bg-signal/60", inProgress: "bg-signal", planned: "bg-fg-subtle", delayed: "bg-warning/80", blocked: "bg-negative", awaitingAudit: "bg-warning", awaitingOwner: "bg-warning/60" };

/** Filters and list. The page is static (prerendered with every item); administrators' status changes are added when they load, and the filters live in `?status=` and `?area=` on the client. */
export function RoadmapBoard() {
  const t = useTranslations("roadmap");
  const locale = useLocale();
  const { items: all, changes } = useRoadmap();
  const counts = roadmapCounts(all);
  const [active, setActive] = useState<RoadmapStatus | null>(null);
  const [area, setArea] = useState<RoadmapCategory | null>(null);
  useEffect(() => {
    const read = () => { const q = new URLSearchParams(window.location.search); const s = q.get("status"); const a = q.get("area"); setActive(isStatus(s) ? s : null); setArea(isCategory(a) ? a : null); };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  const setParam = (k: "status" | "area", v: string | null) => {
    const url = new URL(window.location.href);
    if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
    window.history.pushState(null, "", url);
  };
  const choose = (s: RoadmapStatus | null) => { setActive(s); setParam("status", s); };
  const chooseArea = (a: RoadmapCategory | null) => { setArea(a); setParam("area", a); };
  const items = all.filter((i) => (!active || i.status === active) && (!area || i.category === area));
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const num = (n: number) => new Intl.NumberFormat(locale).format(n);
  const date = (d: string) => <time dateTime={d}>{day.format(new Date(`${d}T00:00:00Z`))}</time>;
  const chip = "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors";
  const on = "border-accent bg-accent/10 text-fg";
  const off = "border-border text-fg-muted hover:text-fg";

  return (
    <>
      <section aria-labelledby="progress" className="mt-8 rounded-2xl border border-border p-5 sm:p-6" data-testid="roadmap-progress">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="progress" className="font-display text-xl font-semibold">{t("progressTitle")}</h2>
          <p className="text-sm text-fg-muted">{t("progressDone", { done: num(doneCount(all)), total: num(all.length) })}</p>
        </div>
        <div className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {ROADMAP_STATUSES.filter((s) => counts[s]).map((s) => <span key={s} className={BAR[s]} style={{ flexGrow: counts[s] }} />)}
        </div>
        <div role="group" aria-label={t("filter")} className="mt-4 flex flex-wrap gap-2" data-testid="roadmap-filter">
          <button type="button" aria-pressed={!active} onClick={() => choose(null)} className={cn(chip, !active ? on : off)}>{t("all")} <span className="tabular-nums text-fg-subtle">{num(all.length)}</span></button>
          {ROADMAP_STATUSES.filter((s) => counts[s] || active === s).map((s) => {
            const { icon: I } = STATUS_META[s];
            return (
              <button key={s} type="button" aria-pressed={active === s} onClick={() => choose(s)} title={t(`statusHint.${s}`)} data-status={s} className={cn(chip, active === s ? on : off)}>
                <span className={cn("size-2 rounded-full", BAR[s])} aria-hidden /><I className="size-3.5" aria-hidden /> {t(`status.${s}`)} <span className="tabular-nums text-fg-subtle">{num(counts[s])}</span>
              </button>
            );
          })}
        </div>
      </section>
      <div role="group" aria-label={t("filterArea")} className="-mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-2 scrollbar-thin sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-6" data-testid="roadmap-areas">
        {[null, ...ROADMAP_CATEGORIES].map((c) => {
          const list = c ? all.filter((i) => i.category === c) : all;
          const done = doneCount(list);
          return (
            <button key={c ?? "all"} type="button" aria-pressed={area === c} onClick={() => chooseArea(c)} data-area={c ?? undefined} className={cn("flex w-36 shrink-0 flex-col justify-between gap-2 rounded-xl border px-3 py-2.5 text-start text-sm transition-colors sm:w-auto sm:min-w-0", area === c ? on : off)}>
              <span className="[overflow-wrap:anywhere]">{c ? t(`category.${c}`) : t("allAreas")}</span>
              <span className="flex items-center gap-2"><span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3" aria-hidden><span className="block h-full rounded-full bg-positive" style={{ width: `${(done / list.length) * 100}%` }} /></span><span className="text-xs tabular-nums text-fg-subtle" >{num(done)}/{num(list.length)}</span></span>
            </button>
          );
        })}
      </div>
      {active && <p className="mt-3 text-sm text-fg-muted">{t(`statusHint.${active}`)}</p>}
      <p className="sr-only" aria-live="polite">{active || area ? t("count", { n: items.length }) : ""}</p>

      {items.length === 0 ? <p className="mt-10 text-fg-muted">{t("empty")}</p> : (
        <ul className="scroll-reveal mt-8 grid items-start gap-4 lg:grid-cols-2" data-testid="roadmap-items">
          {items.map((it) => {
            const { icon: I, tone } = STATUS_META[it.status];
            return (
              <li key={it.key} id={it.key} className="card flex scroll-mt-28 flex-col p-5" data-testid="roadmap-item" data-key={it.key} data-status={it.status}>
                <p className="mb-2 text-xs text-fg-subtle">{t(`category.${it.category}`)} · {t("since")} {date(it.since)}</p>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold [overflow-wrap:anywhere]">{t(`items.${it.key}.title`)}</h2>
                  <Badge tone={tone} className="whitespace-normal"><I aria-hidden /> {t(`status.${it.status}`)}</Badge>
                </div>
                <p className="mt-2 text-fg-muted">{t(`items.${it.key}.description`)}</p>
                {it.change && <ChangeNote note={it.change.note} evidence={it.change.evidenceUrl} className="mt-3" />}
                <details className="group mt-auto pt-4 [&_summary::-webkit-details-marker]:hidden">
                <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-accent">{t("more")}<span className="sr-only">: {t(`items.${it.key}.title`)}</span><ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden /></summary>
                <dl className="mt-3 grid gap-3 border-t border-border pt-4 text-sm">
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.done")}</dt><dd className="mt-0.5">{t(`items.${it.key}.done`)}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.remaining")}</dt><dd className="mt-0.5">{t(`items.${it.key}.remaining`)}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.deps")}</dt>
                    <dd className="mt-0.5">{it.deps.length ? (
                      <span className="flex flex-wrap gap-x-3 gap-y-1">{it.deps.map((d) => (
                        <Link key={d} href={`/roadmap#${d}`} onClick={() => { setActive(null); setArea(null); }} className="inline-flex min-h-6 items-center text-accent underline-offset-2 hover:underline">{t(`items.${d}.title`)}</Link>
                      ))}</span>
                    ) : t("fields.none")}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.verify")}</dt>
                    <dd className="mt-1 flex flex-wrap gap-1.5">{it.verify.map((v) => <Badge key={v} className="whitespace-normal">{t(`verify.${v}`)}</Badge>)}</dd></div>
                  <div><dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{t("fields.docs")}</dt>
                    <dd className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1" dir="ltr">{it.docs.map((d) => (
                      <a key={d} href={DOCS_BASE + d} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center gap-1 font-mono text-xs text-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]">{d}<ExternalLink className="size-3" aria-hidden /></a>
                    ))}</dd></div>
                </dl>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-16 grid gap-12 lg:grid-cols-2">
        <section aria-labelledby="releases">
          <h2 id="releases" className="scroll-mt-28 font-display text-2xl font-semibold">{t("releasesTitle")}</h2>
          <p className="mt-2 text-sm text-fg-muted">{t("releasesIntro")}</p>
          <ol className="mt-5 grid gap-5 border-s border-border ps-5" data-testid="roadmap-releases">
            {RELEASES.map((r) => (
              <li key={r.key}><p className="text-xs text-fg-subtle">{date(r.date)}{r.commit && <> · <a href={commitUrl(r.commit)} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline" dir="ltr">{r.commit}</a></>}</p><p className="mt-1">{t(`releases.${r.key}`)}</p></li>
            ))}
          </ol>
        </section>
        <section aria-labelledby="history">
          <h2 id="history" className="scroll-mt-28 font-display text-2xl font-semibold">{t("historyTitle")}</h2>
          <p className="mt-2 text-sm text-fg-muted">{t("historyIntro")}</p>
          <ol className="mt-5 grid gap-5 border-s border-border ps-5" data-testid="roadmap-history">
            {changes.map((h) => (
              <li key={h.id} data-testid="roadmap-change"><p className="text-xs text-fg-subtle">{date(h.createdAt.slice(0, 10))}</p><p className="mt-1">{t(`items.${h.itemKey}.title`)}: <span className="text-fg-muted">{t(`status.${h.fromStatus}`)}</span> <span aria-hidden className="inline-block rtl:-scale-x-100">→</span> {t(`status.${h.toStatus}`)}</p>
                <ChangeNote note={h.note} evidence={h.evidenceUrl} className="mt-2" /></li>
            ))}
            {ROADMAP_HISTORY.map((h) => (
              <li key={`${h.date}:${h.key}`}><p className="text-xs text-fg-subtle">{date(h.date)}</p><p className="mt-1">{t(`items.${h.key}.title`)}: <span className="text-fg-muted">{t(`status.${h.from}`)}</span> <span aria-hidden className="inline-block rtl:-scale-x-100">→</span> {t(`status.${h.to}`)}</p></li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}

/** The administrator's reason, shown as written, with the link that proves it. */
function ChangeNote({ note, evidence, className }: { note: string; evidence: string | null; className?: string }) {
  const t = useTranslations("roadmap");
  const href = evidence ? safeHref(evidence) : null;
  return (
    <div className={cn("rounded-lg border border-border bg-surface-2/50 px-3 py-2 text-sm text-fg-muted", className)}>
      <p className="[overflow-wrap:anywhere]" dir="auto">{note}</p>
      {href && <a href={href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-6 items-center gap-1 text-accent hover:underline">{t("evidence")} <ExternalLink className="size-3" aria-hidden /></a>}
    </div>
  );
}
