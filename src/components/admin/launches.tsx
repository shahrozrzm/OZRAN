"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Coins, Eye, EyeOff, RotateCcw, Rocket } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Address, EmptyState, ErrorState, Notice, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { PhaseBadge } from "@/components/launchpad/curves/shared";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { CURVE_PHASES, MAX_AUTO_MIGRATION_ATTEMPTS, type CurvePhase } from "@/lib/launchpad/curve-phase";
import { timeAgo } from "@/lib/utils";
import { Pager, usePageInRange, td, th, type AdminTabProps } from "./shared";

type Curve = { id: string; address: string; mint: string; network: string; creator: string; tokenName: string | null; tokenSymbol: string | null; phase: CurvePhase; hidden: boolean; migrationAttempts: number; lastMigrationError: string | null; createdAtChain: string };
type Token = { id: string; mint: string; network: string; program: string; name: string; symbol: string; creatorWallet: string; createdAt: string };
type Action = "hide" | "show" | "retry";

/** Curve launches and tokens created here. Hiding and retrying change our own records only, never the chain. */
export function AdminLaunches({ permissions }: AdminTabProps) {
  const t = useTranslations("admin.launches");
  const a = useTranslations("admin");
  const p = useTranslations("curves.phase");
  const locale = useLocale();
  const canManage = permissions.includes("admin.launches.manage");
  const [view, setView] = useState("curves");
  const [filter, setFilter] = useState("all");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [ask, setAsk] = useState<{ curve: Curve; action: Action } | null>(null);
  const { data, error, refresh } = useApi<{ curves: Curve[]; tokens: Token[]; total: number; attention: number }>(`/api/admin/launches?${new URLSearchParams({ view, filter, page: String(page), ...(q ? { q } : {}) })}`);
  usePageInRange(page, data, setPage);
  const reset = (f: () => void) => { f(); setPage(1); };
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="admin-launches">
      <Notice tone="neutral">{t("note")}</Notice>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Tabs value={view} onValueChange={(v) => reset(() => setView(v))}><TabsList><TabsTrigger value="curves">{t("curves")}</TabsTrigger><TabsTrigger value="tokens">{t("tokens")}</TabsTrigger></TabsList></Tabs>
          {view === "curves" && (
            <Select className="w-auto min-w-44" aria-label={t("filter")} value={filter} onChange={(e) => reset(() => setFilter(e.target.value))} data-testid="launch-filter">
              <option value="all">{t("all")}</option><option value="attention">{t("attention")}</option><option value="hidden">{t("hidden")}</option>
              {CURVE_PHASES.map((x) => <option key={x} value={x}>{p(x)}</option>)}
            </Select>
          )}
          <form className="min-w-52 flex-1" onSubmit={(e) => { e.preventDefault(); reset(() => setQ(typed.trim())); }}><Input type="search" value={typed} maxLength={64} onChange={(e) => { setTyped(e.target.value); if (!e.target.value) reset(() => setQ("")); }} placeholder={t("search")} aria-label={t("search")} data-testid="launch-search" /></form>
        </div>
        {!!data?.attention && filter !== "attention" && view === "curves" && <button type="button" className="w-full border-b border-border px-5 py-3 text-start text-sm text-accent hover:underline" onClick={() => reset(() => setFilter("attention"))}>{t("waiting", { n: data.attention })}</button>}
        {error ? <div className="p-5"><ErrorState message={error.message} onRetry={refresh} /></div> : !data ? <div className="p-5"><Skeleton className="h-40" /></div> : !data.total ? <div className="p-5"><EmptyState icon={view === "curves" ? <Rocket className="size-5" /> : <Coins className="size-5" />} title={a("none")} /></div> : (
          <>
            <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-border"><th className={th}>{t("token")}</th><th className={th}>{t("creator")}</th><th className={th}>{a("projects.network")}</th><th className={th}>{view === "curves" ? t("state") : t("standard")}</th><th className={th}>{t("created")}</th>{view === "curves" && canManage && <th className={th}>{t("actions")}</th>}</tr></thead>
              <tbody>
                {data.curves.map((c) => (
                  <tr key={c.id} className="border-b border-border/60 align-top last:border-0" data-testid="launch-row">
                    <td className={td}><Link href={`/app/launchpad/curves/${c.address}`} className="font-medium hover:text-accent">{c.tokenName ?? c.tokenSymbol ?? `${c.mint.slice(0, 4)}…${c.mint.slice(-4)}`}</Link><div className="text-xs text-fg-subtle"><Address value={c.mint} className="whitespace-nowrap" /></div></td>
                    <td className={`${td} text-xs`}><Address value={c.creator} className="whitespace-nowrap" /></td>
                    <td className={`${td} capitalize`}>{c.network}</td>
                    <td className={td}><span className="flex flex-wrap gap-1.5"><PhaseBadge phase={c.phase} />{c.hidden && <Badge tone="warning">{t("hidden")}</Badge>}</span>
                      {(c.phase === "MIGRATION_FAILED" || c.phase === "MANUAL_INTERVENTION") && <p className="mt-1 max-w-72 text-xs break-words text-fg-muted">{t("attempts", { n: c.migrationAttempts, max: MAX_AUTO_MIGRATION_ATTEMPTS })}{c.lastMigrationError && <span dir="ltr" className="mt-0.5 block text-start font-mono">{c.lastMigrationError.slice(0, 160)}</span>}</p>}</td>
                    <td className={`${td} text-xs text-fg-muted`}>{timeAgo(c.createdAtChain, locale)}</td>
                    {canManage && <td className={td}><span className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setAsk({ curve: c, action: c.hidden ? "show" : "hide" })} data-testid="launch-visibility">{c.hidden ? <Eye /> : <EyeOff />} {t(c.hidden ? "show" : "hide")}</Button>
                      {(c.phase === "MIGRATION_FAILED" || c.phase === "MANUAL_INTERVENTION") && <Button size="sm" variant="secondary" onClick={() => setAsk({ curve: c, action: "retry" })} data-testid="launch-retry"><RotateCcw /> {t("retry")}</Button>}
                    </span></td>}
                  </tr>
                ))}
                {data.tokens.map((k) => (
                  <tr key={k.id} className="border-b border-border/60 last:border-0" data-testid="token-row">
                    <td className={td}><span className="font-medium">{k.name}</span> <span className="text-xs text-fg-muted">{k.symbol}</span><div className="text-xs text-fg-subtle"><Address value={k.mint} className="whitespace-nowrap" /></div></td>
                    <td className={`${td} text-xs`}><Address value={k.creatorWallet} className="whitespace-nowrap" /></td>
                    <td className={`${td} capitalize`}>{k.network}</td>
                    <td className={td}>{k.program === "TOKEN_2022" ? "Token-2022" : "SPL Token"}</td>
                    <td className={`${td} text-xs text-fg-muted`}>{timeAgo(k.createdAt, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <Pager page={page} total={data.total} pageSize={25} onPage={setPage} />
          </>
        )}
      </Card>
      <Dialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>{ask && <Confirm key={ask.curve.id + ask.action} {...ask} onDone={() => { setAsk(null); refresh(); }} />}</Dialog>
    </div>
  );
}

function Confirm({ curve, action, onDone }: { curve: Curve; action: Action; onDone: () => void }) {
  const t = useTranslations("admin.launches");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/admin/launches/${curve.id}`, { method: "PATCH", json: { action, reason: reason.trim() } });
      toast.success(t("done"));
      onDone();
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  }
  return (
    <DialogContent title={`${t(action)}: ${curve.tokenName ?? curve.tokenSymbol ?? curve.mint.slice(0, 8)}`} description={t(`${action}Hint`)}>
      <div className="grid gap-4">
        <label className="grid gap-1.5 text-sm">{t("reason")}<Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="launch-reason" /></label>
        <StillNeeded items={[[reason.trim().length < 10, t("reason"), 10]]} />
        <Button loading={busy} disabled={reason.trim().length < 10} onClick={save} data-testid="launch-confirm">{t(action)}</Button>
      </div>
    </DialogContent>
  );
}
