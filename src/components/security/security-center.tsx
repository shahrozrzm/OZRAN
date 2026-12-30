"use client";
/**
 * Security Center: live, checkable facts about OZRAN's security posture, plus the public incident history.
 * Every value comes from /api/platform/security (read from the chain or the database) or /api/platform/incidents.
 * Where a check could not run, the page says "not checked"; it never shows that as a pass.
 */
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { AlertTriangle, CheckCircle2, CircleSlash, FileCode2, History, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber } from "@/lib/utils";

type Program = { key: string; id: string; network: "devnet" | "mainnet"; checked: boolean; executable: boolean | null; upgradeAuthority: string | null; lastDeploySlot: number | null };
type Security = {
  programs: Program[]; auditChain: { checked: boolean; ok: boolean | null; rows: number | null; lastSeq: number | null; firstBreak: number | null };
  emergency: Record<string, boolean>; mainnetEnabled: boolean; mainnetServices: string[]; externalAudit: boolean; checkedAt: string;
};
type Incident = { id: string; title: string; severity: "minor" | "major" | "critical"; status: string; components: string[]; startedAt: string; resolvedAt: string | null; updates: { status: string; message: string; createdAt: string }[] };

const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;
const sevTone = { minor: "warning", major: "negative", critical: "negative" } as const;

export function SecurityCenter() {
  const t = useTranslations("securityCenter");
  const locale = useLocale();
  const sec = useApi<Security>("/api/platform/security", { refreshMs: 300_000 });
  const inc = useApi<{ incidents: Incident[]; open: number }>("/api/platform/incidents", { refreshMs: 120_000 });
  const when = (d: string) => new Date(d).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  if (sec.error) return <ErrorState message={sec.error.message} onRetry={sec.refresh} />;
  const s = sec.data;
  const paused = s ? Object.entries(s.emergency).filter(([, v]) => v).map(([k]) => k) : [];

  return (
    <div className="grid gap-6" data-testid="security-center">
      <section aria-label={t("postureTitle")} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="security-posture">
        {!s ? [0, 1, 2, 3].map((k) => <Skeleton key={k} className="h-[112px] lg:h-[156px]" />) : (
          <>
            <Fact icon={s.externalAudit ? ShieldCheck : ShieldOff} tone={s.externalAudit ? "positive" : "warning"} label={t("externalAudit")} value={s.externalAudit ? t("auditDone") : t("auditNone")} note={t("auditNoneNote")} testid="fact-audit" />
            <Fact icon={CircleSlash} tone={s.mainnetEnabled ? "warning" : "neutral"} label={t("mainnet")} value={s.mainnetEnabled ? t("mainnetOn", { n: formatNumber(s.mainnetServices.length, locale) }) : t("mainnetOff")} note={t("mainnetNote")} testid="fact-mainnet" />
            <Fact icon={s.auditChain.ok ? CheckCircle2 : AlertTriangle} tone={!s.auditChain.checked ? "neutral" : s.auditChain.ok ? "positive" : "negative"} label={t("auditLog")}
              value={!s.auditChain.checked ? t("notChecked") : s.auditChain.ok ? t("chainOk", { rows: formatNumber(s.auditChain.rows ?? 0, locale) }) : t("chainBroken", { seq: s.auditChain.firstBreak ?? 0 })} note={t("auditLogNote")} testid="fact-chain" />
            <Fact icon={paused.length ? AlertTriangle : CheckCircle2} tone={paused.length ? "warning" : "positive"} label={t("emergency")} value={paused.length ? t("pausedCount", { n: paused.length }) : t("nothingPaused")} note={t("emergencyNote")} testid="fact-emergency" />
          </>
        )}
      </section>

      <section className="card overflow-hidden" data-testid="security-programs">
        <div className="p-5 pb-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><FileCode2 className="size-5 text-accent" aria-hidden />{t("programsTitle")}</h2>
          <p className="mt-1 text-xs text-fg-muted">{t("programsNote")}</p>
        </div>
        <div className="overflow-x-auto" role="region" aria-label={t("programsTitle")} tabIndex={0}>
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="border-y border-border text-xs text-fg-subtle">
              <th className="px-5 py-2 text-start font-medium">{t("program")}</th><th className="px-5 py-2 text-start font-medium">{t("address")}</th>
              <th className="px-5 py-2 text-start font-medium">{t("upgradeAuthority")}</th><th className="px-5 py-2 text-start font-medium">{t("lastDeploy")}</th>
            </tr></thead>
            <tbody>
              {!s && [0, 1].map((k) => <tr key={k} className="border-b border-border/60 last:border-0"><td colSpan={4} className="h-[66px] px-5 sm:h-[47px]"><Skeleton className="h-4" /></td></tr>)}
              {(s?.programs ?? []).map((p) => (
                <tr key={p.id} className="border-b border-border/60 last:border-0">
                  <td className="px-5 py-3"><span className="font-medium">{t(`programName.${p.key}`)}</span> <Badge tone="warning">{p.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge></td>
                  <td className="px-5 py-3"><a className="font-mono text-xs underline" dir="ltr" href={explorerUrl("address", p.id, p.network)} target="_blank" rel="noreferrer">{short(p.id)}</a></td>
                  <td className="px-5 py-3 text-xs">{!p.checked ? <span className="text-fg-muted">{t("notChecked")}</span>
                    : !p.executable ? <span className="text-negative">{t("notDeployed")}</span>
                    : p.upgradeAuthority ? <span className="inline-flex items-center gap-1"><KeyRound className="size-3.5 text-warning" aria-hidden /><a className="font-mono underline" dir="ltr" href={explorerUrl("address", p.upgradeAuthority, p.network)} target="_blank" rel="noreferrer">{short(p.upgradeAuthority)}</a></span>
                    : <Badge tone="positive">{t("immutable")}</Badge>}</td>
                  <td className="px-5 py-3 font-mono text-xs tabular" dir="ltr">{p.lastDeploySlot ? p.lastDeploySlot.toLocaleString("en") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-border px-5 py-3 text-xs text-fg-muted">{t("upgradeNote")}</p>
      </section>

      <section className="card p-5" data-testid="security-powers">
        <h2 className="font-display text-lg font-semibold">{t("powersTitle")}</h2>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div><h3 className="text-sm font-medium text-positive">{t("canTitle")}</h3>
            <ul className="mt-2 grid list-disc gap-1.5 ps-5 text-sm text-fg-muted">{(["can1", "can2", "can3", "can4"] as const).map((k) => <li key={k}>{t(k)}</li>)}</ul></div>
          <div><h3 className="text-sm font-medium text-negative">{t("cannotTitle")}</h3>
            <ul className="mt-2 grid list-disc gap-1.5 ps-5 text-sm text-fg-muted">{(["cannot1", "cannot2", "cannot3"] as const).map((k) => <li key={k}>{t(k)}</li>)}</ul></div>
        </div>
        <p className="mt-4 text-xs text-fg-subtle">{t.rich("powersMore", { docs: (c) => <Link href="/docs/wallets-security" className="underline">{c}</Link>, transparency: (c) => <Link href="/transparency" className="underline">{c}</Link> })}</p>
      </section>

      <section className="card p-5" data-testid="security-incidents">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><History className="size-5 text-accent" aria-hidden />{t("incidentsTitle")}</h2>
        <p className="mt-1 text-xs text-fg-muted">{t("incidentsNote")}</p>
        <div className="mt-4">
          {inc.error ? <ErrorState message={inc.error.message} onRetry={inc.refresh} />
            : !inc.data ? <Skeleton className="h-56" />
            : !inc.data.incidents.length ? <EmptyState icon={<CheckCircle2 className="size-5" />} title={t("noIncidentsTitle")} description={t("noIncidents")} />
            : (
              <ol className="grid gap-3">
                {inc.data.incidents.map((i, n) => (
                  <motion.li key={i.id} initial={{ opacity: 0, y: 6 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: Math.min(n, 5) * 0.04 }}
                    className="rounded-xl border border-border p-4" data-testid="incident">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium">{i.title}</h3>
                      <span className="flex flex-wrap gap-1.5"><Badge tone={sevTone[i.severity]}>{t(`severity.${i.severity}`)}</Badge><Badge tone={i.status === "resolved" ? "positive" : "warning"}>{t(`status.${i.status}`)}</Badge></span>
                    </div>
                    <p className="mt-1 text-xs text-fg-subtle">{when(i.startedAt)}{i.resolvedAt && ` → ${when(i.resolvedAt)}`} · <span dir="ltr">{i.components.join(", ")}</span></p>
                    <ol className="mt-3 grid gap-2 border-s border-border ps-4">
                      {i.updates.map((u, k) => (
                        <li key={k} className="text-sm"><span className="text-xs font-medium text-fg-muted">{t(`status.${u.status}`)} · {when(u.createdAt)}</span><p className="mt-0.5 whitespace-pre-line">{u.message}</p></li>
                      ))}
                    </ol>
                  </motion.li>
                ))}
              </ol>
            )}
        </div>
      </section>
      {s && <p className="text-xs text-fg-subtle">{t("checkedAt", { time: when(s.checkedAt) })}</p>}
    </div>
  );
}

function Fact({ icon: Icon, tone, label, value, note, testid }: { icon: typeof ShieldCheck; tone: "positive" | "warning" | "negative" | "neutral"; label: string; value: string; note: string; testid: string }) {
  const color = { positive: "text-positive", warning: "text-warning", negative: "text-negative", neutral: "text-fg-muted" }[tone];
  return (
    <div className="card p-4" data-testid={testid} data-tone={tone}>
      <div className="flex items-center gap-2 text-xs text-fg-muted"><Icon className={cn("size-4", color)} aria-hidden />{label}</div>
      <div className={cn("mt-1.5 font-display text-base font-semibold", color)}>{value}</div>
      <p className="mt-1 text-xs text-fg-subtle">{note}</p>
    </div>
  );
}
