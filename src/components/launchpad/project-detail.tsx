"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { CalendarClock, ExternalLink, FileText, Globe, Pencil, PieChart, Send, ShieldAlert, Trash2 } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Field, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Address, EmptyState, ErrorState, Notice, Skeleton, Stat, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { AllocationDonut } from "@/components/charts/simple-charts";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, formatUsd, fromBaseUnits, safeHref } from "@/lib/utils";
import { launchPhase } from "@/lib/launchpad/schema";
import type { MarketPair, MarketToken } from "@/lib/market/types";
import { PhaseBadge, ProjectLogo } from "./project-card";
import { LaunchEditor } from "./launch-editor";
import { OnchainSale } from "./onchain-sale";
import { SaleRoom } from "./sale-room";
import { ReportButton } from "@/components/reports/report-button";
import { LiveDot } from "@/components/ui/live";
import { acceptedInfo, STATUS_TONE, type ProjectView } from "./types";
import { REVIEW_CHECKLIST, VerificationCard, type ReviewChecklistKey } from "./verification-card";
import { LAUNCHPAD_TERMS_VERSION } from "@/lib/launchpad/terms";

type Detail = {
  project: ProjectView & { owner: { id: string } };
  token: { mint: { mintAuthority: string | null; freezeAuthority: string | null; supply: string; decimals: number } | null; market: MarketToken | null; pairs: MarketPair[] } | null;
  isOwner: boolean; isMod: boolean; canModerate: boolean;
};

export function ProjectDetail({ id }: { id: string }) {
  const t = useTranslations("launchpad");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const confirm = useConfirm();
  const { data, error, loading, refresh } = useApi<Detail>(`/api/projects/${encodeURIComponent(id)}`);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsOk, setTermsOk] = useState(false);

  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-96" />;
  if (!data) return null;
  const { project: p, token, isOwner, isMod, canModerate } = data;
  const launch = p.launches[0];
  const editable = isOwner && p.status !== "SUSPENDED";

  async function act(kind: "submit" | "delete") {
    if (kind === "delete" && !(await confirm({ text: t("confirmDelete"), action: tc("delete"), danger: true }))) return;
    setBusy(kind);
    try {
      if (kind === "submit") { await api(`/api/projects/${p.id}/submit`, { method: "POST", json: { acceptTerms: LAUNCHPAD_TERMS_VERSION } }); toast.success(t("submitted")); setTermsOpen(false); setTermsOk(false); void refresh(); }
      else { await api(`/api/projects/${p.id}`, { method: "DELETE" }); toast.success(t("deleted")); router.push("/app/launchpad/mine"); }
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }

  const links = ([["website", p.website, Globe], ["whitepaper", p.whitepaper, FileText], ["X", p.twitter, ExternalLink], ["Telegram", p.telegram, ExternalLink], ["Discord", p.discord, ExternalLink]] as const).filter(([, u]) => u);

  return (
    <div className="grid gap-6">
      <Card className="overflow-hidden">
        {p.bannerUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- user-supplied https or same-origin upload
          <img src={p.bannerUrl} alt="" className="h-40 w-full object-cover md:h-56" />
        )}
        <div className="flex flex-wrap items-start gap-4 p-5">
          <ProjectLogo p={p} size={64} />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-semibold">{p.name}</h1>
            <p className="text-sm text-fg-muted">{p.tokenName} · <bdi dir="ltr">${p.tokenSymbol}</bdi></p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(isOwner || isMod) && <Badge tone={STATUS_TONE[p.status]}>{t(`status.${p.status}`)}</Badge>}
              <PhaseBadge launch={launch} />
              <Badge tone={p.network === "mainnet" ? "warning" : "neutral"}>{p.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
              {p.featured && <Badge tone="accent">{t("featured")}</Badge>}
            </div>
          </div>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary" size="sm"><Link href={`/app/launchpad/${p.slug}/edit`}><Pencil /> {tc("edit")}</Link></Button>
              <Button variant="secondary" size="sm" onClick={() => setLaunchOpen(true)}><CalendarClock /> {launch ? t("editLaunch") : t("planLaunch")}</Button>
              {["DRAFT", "REJECTED"].includes(p.status) && <Button variant="metal" size="sm" onClick={() => setTermsOpen(true)} data-testid="submit-review"><Send /> {t("submitReview")}</Button>}
              {["DRAFT", "REJECTED"].includes(p.status) && <Button variant="ghost" size="sm" loading={busy === "delete"} onClick={() => act("delete")} aria-label={tc("delete")}><Trash2 /></Button>}
            </div>
          )}
          {!isOwner && p.status === "APPROVED" && <ReportButton type="project" id={p.id} network={p.network} name={p.name} />}
        </div>
        {isOwner && p.status === "REJECTED" && p.reviewNote && <div className="px-5 pb-5"><Notice tone="negative" title={t("rejectedTitle")}>{p.reviewNote}</Notice></div>}
        {isOwner && p.status === "PENDING_REVIEW" && <div className="px-5 pb-5"><Notice tone="signal">{t("pendingNote")}</Notice></div>}
        {isOwner && p.status === "SUSPENDED" && <div className="px-5 pb-5"><Notice tone="warning" title={t("status.SUSPENDED")}>{p.reviewNote ?? t("suspendedNote")}</Notice></div>}
      </Card>

      <Dialog open={termsOpen} onOpenChange={(o) => { if (busy) return; setTermsOpen(o); if (!o) setTermsOk(false); }}>
        <DialogContent title={t("termsTitle")} description={t("termsIntro")} data-testid="terms-dialog">
          <p className="rounded-xl border border-border bg-surface-2/50 p-3 text-sm leading-relaxed text-fg-muted">{t("termsPoints")}</p>
          <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" checked={termsOk} onChange={(e) => setTermsOk(e.target.checked)} data-testid="accept-terms" />
            <span>{t.rich("termsAccept", {
              terms: (c) => <Link href="/legal/launchpad" target="_blank" className="underline hover:text-fg">{c}</Link>,
              aup: (c) => <Link href="/legal/acceptable-use" target="_blank" className="underline hover:text-fg">{c}</Link>,
            })}</span>
          </label>
          <Button className="mt-5 w-full" variant="metal" disabled={!termsOk} loading={busy === "submit"} onClick={() => act("submit")} data-testid="confirm-submit"><Send /> {t("termsConfirm")}</Button>
        </DialogContent>
      </Dialog>

      {canModerate && <ModerationBar project={p} onDone={refresh} />}

      <Tabs defaultValue="overview">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">{t("tabs.overview")}</TabsTrigger>
          <TabsTrigger value="room" data-testid="tab-room"><LiveDot className="me-1.5" />{t("tabs.room")}</TabsTrigger>
          <TabsTrigger value="sale">{t("tabs.sale")}</TabsTrigger>
          <TabsTrigger value="token">{t("tabs.token")}</TabsTrigger>
          <TabsTrigger value="tokenomics">{t("tabs.tokenomics")}</TabsTrigger>
          <TabsTrigger value="roadmap">{t("tabs.roadmap")}</TabsTrigger>
          <TabsTrigger value="team">{t("tabs.team")}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-4 lg:grid-cols-[1fr_300px]">
          <Card><CardContent className="whitespace-pre-line pt-5 text-sm leading-relaxed text-fg-muted">{p.description}</CardContent></Card>
          <Card>
            <CardHeader><CardTitle>{t("links")}</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              {links.length ? links.map(([label, url, Icon]) => (
                <a key={label} href={url!} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-2 text-sm text-fg-muted hover:text-accent"><Icon className="size-4" />{label === "website" || label === "whitepaper" ? t(`fields.${label}`) : label}</a>
              )) : <p className="text-sm text-fg-subtle">{t("noLinks")}</p>}
              <p className="mt-2 text-[11px] leading-relaxed text-fg-subtle">{t("selfReported")}</p>
            </CardContent>
          </Card>
          <div className="lg:col-start-2"><VerificationCard projectId={p.id} /></div>
        </TabsContent>

        <TabsContent value="room" className="mt-4">
          <ProjectRoom id={p.id} network={p.network} />
        </TabsContent>

        <TabsContent value="sale" className="mt-4 grid gap-4">
          <OnchainSale project={p} isOwner={!!isOwner} tokenDecimals={token?.mint?.decimals ?? null} />
          {!launch ? <EmptyState icon={<CalendarClock className="size-5" />} title={t("noLaunch")} /> : <LaunchSummary launch={launch} tokenDecimals={token?.mint?.decimals ?? null} symbol={p.tokenSymbol} locale={locale} />}
        </TabsContent>

        <TabsContent value="token" className="mt-4 grid gap-4">
          {!p.tokenMint ? <EmptyState title={t("noMint")} description={t("noMintDesc")} /> : (
            <>
              <Card>
                <CardHeader><CardTitle>{t("onchain")}</CardTitle><Address value={p.tokenMint} href={explorerUrl("address", p.tokenMint, p.network)} head={6} tail={6} /></CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {!token?.mint ? <p className="text-sm text-warning sm:col-span-4">{t("mintNotFound", { network: p.network })}</p> : (
                    <>
                      <Stat label={t("supply")} value={<span className="tabular">{formatNumber(Number(fromBaseUnits(token.mint.supply, token.mint.decimals)), locale, { compact: true })}</span>} />
                      <Stat label={t("decimals")} value={token.mint.decimals} />
                      <Stat label={t("mintAuthority")} value={token.mint.mintAuthority ? <Badge tone="warning">{t("active")}</Badge> : <Badge tone="positive">{t("revoked")}</Badge>} />
                      <Stat label={t("freezeAuthority")} value={token.mint.freezeAuthority ? <Badge tone="warning">{t("active")}</Badge> : <Badge tone="positive">{t("revoked")}</Badge>} />
                    </>
                  )}
                </CardContent>
                {token?.market && (
                  <CardContent className="grid gap-4 border-t border-border pt-5 sm:grid-cols-3">
                    <Stat label={t("price")} value={formatUsd(token.market.priceUsd, locale)} />
                    <Stat label={t("liquidity")} value={formatUsd(token.market.liquidity, locale, { compact: true })} />
                    <Stat label={t("volume24h")} value={formatUsd(token.market.volume24h, locale, { compact: true })} />
                  </CardContent>
                )}
                <CardContent className="flex flex-wrap gap-3 border-t border-border pt-4 text-sm">
                  <Link href={`/app/trade?mint=${p.tokenMint}&network=${p.network}`} className="text-accent hover:underline" data-testid="project-trade">{t("tradeOrPool")}</Link>
                  <Link href={`/app/scanner/token?address=${p.tokenMint}&network=${p.network}`} className="text-accent hover:underline">{t("openScanner")}</Link>
                  {p.network === "mainnet" && <Link href={`/app/market/${p.tokenMint}`} className="text-accent hover:underline">{t("openMarket")}</Link>}
                </CardContent>
              </Card>
              <PoolsCard pairs={token?.pairs ?? []} network={p.network} />
            </>
          )}
        </TabsContent>

        <TabsContent value="tokenomics" className="mt-4">
          <Card><CardContent className="pt-5">{p.tokenomics?.length ? <AllocationDonut data={p.tokenomics.map((x) => ({ label: x.label, value: x.percent }))} format="pct" /> : <EmptyState icon={<PieChart className="size-5" />} title={t("noTokenomics")} />}<p className="mt-4 text-[11px] text-fg-subtle">{t("selfReported")}</p></CardContent></Card>
        </TabsContent>

        <TabsContent value="roadmap" className="mt-4">
          <Card><CardContent className="pt-5">{p.roadmap?.length ? (
            <ol className="relative grid gap-5 border-s border-border ps-5">
              {p.roadmap.map((r, i) => (
                <li key={i} className="relative">
                  <span className="absolute -start-[25px] top-1.5 size-2.5 rounded-full border border-border-strong bg-surface" />
                  <p className="font-medium">{r.title}{r.quarter && <span className="ms-2 text-xs text-fg-subtle">{r.quarter}</span>}</p>
                  {r.description && <p className="mt-1 text-sm text-fg-muted">{r.description}</p>}
                </li>
              ))}
            </ol>
          ) : <EmptyState title={t("noRoadmap")} />}<p className="mt-4 text-[11px] text-fg-subtle">{t("selfReported")}</p></CardContent></Card>
        </TabsContent>

        <TabsContent value="team" className="mt-4">
          <Card><CardContent className="pt-5">{p.team?.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {p.team.map((m, i) => (
                <li key={i} className="rounded-xl border border-border p-3">
                  <p className="font-medium">{safeHref(m.link) ? <a href={safeHref(m.link)!} target="_blank" rel="noopener noreferrer nofollow" className="hover:text-accent">{m.name}</a> : m.name}</p>
                  {m.role && <p className="text-xs text-fg-muted">{m.role}</p>}
                </li>
              ))}
            </ul>
          ) : <EmptyState title={t("noTeam")} />}<p className="mt-4 text-[11px] text-fg-subtle">{t("teamNote")}</p></CardContent></Card>
        </TabsContent>
      </Tabs>

      {editable && launchOpen && <LaunchEditor projectId={p.id} launch={launch} tokenDecimals={token?.mint?.decimals ?? null} open={launchOpen} onOpenChange={setLaunchOpen} onSaved={refresh} />}
    </div>
  );
}

function LaunchSummary({ launch: l, tokenDecimals, symbol, locale }: { launch: ProjectView["launches"][number]; tokenDecimals: number | null; symbol: string; locale: string }) {
  const t = useTranslations("launchpad");
  const a = acceptedInfo(l.acceptedMint);
  const fmt = (v: string | null) => (v ? `${Number(fromBaseUnits(v, a.decimals)).toLocaleString(locale)} ${a.symbol}` : "—");
  const dt = (d: string) => new Date(d).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const rows: [string, React.ReactNode][] = [
    [t("launch.model"), t(`models.${l.model}`)],
    [t("launch.window"), `${dt(l.startsAt)} → ${dt(l.endsAt)}`],
    [t("launch.hardCap"), fmt(l.hardCap)],
    [t("launch.softCap"), fmt(l.softCap)],
    [t("launch.perWallet"), `${fmt(l.minContribution)} – ${fmt(l.maxContribution)}`],
    [t("launch.tokenAllocation"), tokenDecimals != null ? `${Number(fromBaseUnits(l.tokenAllocation, tokenDecimals)).toLocaleString(locale)} ${symbol}` : "—"],
    [t("launch.liquidityPercent"), `${l.liquidityPercent}%`],
    [t("launch.vesting"), l.vesting ? t("launch.vestingValue", { tge: l.vesting.tgePercent, cliff: l.vesting.cliffDays, duration: l.vesting.durationDays }) : "—"],
  ];
  if (l.model === "WHITELIST") rows.push([t("launch.whitelist"), t("launch.wlCount", { n: l.whitelist.length })]);
  return (
    <Card>
      <CardHeader><CardTitle>{t("plannedParams")}</CardTitle><Badge>{t(`phase.${launchPhase(l)}`)}</Badge></CardHeader>
      <CardContent>
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-border/60 pb-2"><dt className="text-fg-muted">{k}</dt><dd className="text-end tabular">{v}</dd></div>)}
        </dl>
        {l.refundPolicy && <div className="mt-4"><p className="text-sm font-medium">{t("launch.refundPolicy")}</p><p className="mt-1 whitespace-pre-line text-sm text-fg-muted">{l.refundPolicy}</p></div>}
        <p className="mt-4 text-[11px] text-fg-subtle">{t("plannedNote")}</p>
      </CardContent>
    </Card>
  );
}

export function PoolsCard({ pairs, network }: { pairs: MarketPair[]; network: "devnet" | "mainnet" }) {
  const t = useTranslations("launchpad");
  const locale = useLocale();
  return (
    <Card>
      <CardHeader><CardTitle>{t("pools")}</CardTitle></CardHeader>
      {network !== "mainnet" ? <CardContent><p className="text-sm text-fg-muted">{t("poolsMainnetOnly")}</p></CardContent> : !pairs.length ? <CardContent><EmptyState title={t("noPools")} /></CardContent> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-fg-subtle"><tr className="border-b border-border"><th className="px-5 py-2 text-start font-medium">{t("pair")}</th><th className="px-3 py-2 text-start font-medium">DEX</th><th className="px-3 py-2 text-end font-medium">{t("liquidity")}</th><th className="px-3 py-2 text-end font-medium">{t("volume24h")}</th><th className="px-5 py-2 text-start font-medium">{t("lockStatus")}</th></tr></thead>
            <tbody>
              {pairs.slice(0, 15).map((x) => (
                <tr key={x.pairAddress} className="border-b border-border/60 last:border-0">
                  <td className="px-5 py-2.5"><a href={safeHref(x.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="hover:text-accent">{x.baseSymbol}/{x.quoteSymbol}</a></td>
                  <td className="px-3 py-2.5 capitalize text-fg-muted">{x.dex}</td>
                  <td className="px-3 py-2.5 text-end tabular">{formatUsd(x.liquidityUsd, locale, { compact: true })}</td>
                  <td className="px-3 py-2.5 text-end tabular">{formatUsd(x.volume24h, locale, { compact: true })}</td>
                  <td className="px-5 py-2.5"><Badge><ShieldAlert className="size-3" /> {t("lockUnverified")}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-5 py-3 text-[11px] text-fg-subtle">{t("lockNote")}</p>
        </div>
      )}
    </Card>
  );
}

function ModerationBar({ project: p, onDone }: { project: ProjectView; onDone: () => void }) {
  const t = useTranslations("launchpad");
  const tv = useTranslations("launchpad.verification");
  const locale = useLocale();
  const tc = useTranslations("common");
  const [dlg, setDlg] = useState<null | "approve" | "reject" | "suspend">(null);
  const [note, setNote] = useState("");
  const [checks, setChecks] = useState<Partial<Record<ReviewChecklistKey, boolean>>>({});
  const [seen, setSeen] = useState(p.updatedAt); // the version on the screen when the decision was opened (BUG-043)
  const [busy, setBusy] = useState(false);
  async function decide(decision: string, n?: string, checklist?: Partial<Record<ReviewChecklistKey, boolean>>) {
    setBusy(true);
    try {
      await api(`/api/admin/projects/${p.id}/review`, { method: "POST", json: { decision, note: n || undefined, checklist, seen } });
      toast.success(t("moderation.done")); setDlg(null); setNote(""); setChecks({}); onDone();
    } catch (e) {
      toast.error((e as Error).message);
      // Changed since it was opened: close the decision and show the new text, so that it is read before the next one.
      if ((e as { code?: string }).code === "CONFLICT") { setDlg(null); setChecks({}); onDone(); }
    } finally { setBusy(false); }
  }
  // Every item is sent, ticked or not, so the record says what was and was not looked at.
  const fullChecklist = () => Object.fromEntries(REVIEW_CHECKLIST.map((k) => [k, !!checks[k]])) as Record<ReviewChecklistKey, boolean>;
  const needsNote = dlg === "reject" || dlg === "suspend";
  return (
    <Card className="flex flex-wrap items-center gap-3 border-signal/30 p-4" data-testid="moderation-bar">
      <div className="me-auto">
        <p className="text-sm font-medium">{t("moderation.title")}</p>
        {p.termsAcceptedAt && <p className="text-xs text-fg-subtle">{t("termsAccepted", { date: new Date(p.termsAcceptedAt).toLocaleString(locale) })} · v{p.termsVersion}</p>}
      </div>
      {p.status === "PENDING_REVIEW" && <Button size="sm" variant="metal" disabled={busy} onClick={() => { setSeen(p.updatedAt); setDlg("approve"); }} data-testid="mod-approve">{t("moderation.approve")}</Button>}
      {p.status === "PENDING_REVIEW" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => setDlg("reject")}>{t("moderation.reject")}</Button>}
      {p.status === "APPROVED" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => decide(p.featured ? "unfeature" : "feature")}>{p.featured ? t("moderation.unfeature") : t("moderation.feature")}</Button>}
      {p.status === "SUSPENDED" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => decide("reinstate")}>{t("moderation.reinstate")}</Button>}
      {p.status !== "SUSPENDED" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDlg("suspend")}>{t("moderation.suspend")}</Button>}
      <Dialog open={!!dlg} onOpenChange={(v) => !v && !busy && setDlg(null)}>
        <DialogContent title={dlg === "approve" ? t("moderation.approve") : dlg === "reject" ? t("moderation.reject") : t("moderation.suspend")} description={dlg === "approve" ? tv("approveHint") : undefined}>
          {dlg === "approve" && (
            <fieldset className="mb-4 grid gap-2" data-testid="mod-checklist">
              <legend className="mb-1 text-sm font-medium">{tv("checklistTitle")}</legend>
              {REVIEW_CHECKLIST.map((k) => (
                <label key={k} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={!!checks[k]} onChange={(e) => setChecks((c) => ({ ...c, [k]: e.target.checked }))} data-testid={`mod-check-${k}`} />
                  {tv(`items.${k}`)}
                </label>
              ))}
              <p className="text-[11px] text-fg-subtle">{tv("notAudit")}</p>
            </fieldset>
          )}
          <Field label={needsNote ? t("moderation.reason") : t("moderation.noteOptional")} htmlFor="mod-note"><Textarea id="mod-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="mt-4 flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setDlg(null)}>{tc("cancel")}</Button>
            <Button variant="metal" loading={busy} disabled={needsNote && !note.trim()} onClick={() => decide(dlg!, note, dlg === "approve" ? fullChecklist() : undefined)} data-testid="mod-confirm">{tc("confirm")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** The Live Sale Room for the project's on-chain sale, or a note when it has none yet. */
function ProjectRoom({ id, network }: { id: string; network: "devnet" | "mainnet" }) {
  const t = useTranslations("saleRoom");
  const { data, error, refresh } = useApi<{ sale: { address: string } | null }>(`/api/projects/${encodeURIComponent(id)}/sale`);
  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  if (!data.sale) return <EmptyState title={t("noSaleYet")} description={t("noSaleYetDesc")} action={<Button asChild variant="secondary" size="sm"><Link href="/app/launchpad/verify">{t("verifyOther")}</Link></Button>} />;
  return <SaleRoom network={network} sale={data.sale.address} />;
}
