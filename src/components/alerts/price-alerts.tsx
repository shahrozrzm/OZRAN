"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { BellPlus, BellRing, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { useAuth } from "@/components/providers/auth-provider";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { plainNumber } from "@/lib/number-input";
import { formatUsd, timeAgo } from "@/lib/utils";

export type PriceAlert = { id: string; assetId: string; symbol: string; direction: "above" | "below"; targetUsd: number; basePrice: number; active: boolean; triggeredAt: string | null; firedPrice: number | null; createdAt: string };

/** "Set alert" button + dialog for one asset. The server re-reads the live price; the price shown here is only a hint. */
export function PriceAlertButton({ assetId, symbol, priceUsd }: { assetId: string; symbol: string; priceUsd: number | null }) {
  const t = useTranslations("alerts");
  const locale = useLocale();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(target.replace(",", "."));
  const valid = target.trim() !== "" && Number.isFinite(n) && n > 0 && n !== priceUsd;
  const pct = valid && priceUsd ? ((n - priceUsd) / priceUsd) * 100 : null;
  if (!user || priceUsd == null) return null;
  const quick = [-10, -5, 5, 10].map((p) => ({ p, v: priceUsd * (1 + p / 100) }));
  const fmt = (v: number) => (v >= 1 ? v.toFixed(2) : plainNumber(v, 4));
  return (
    <>
      <Button variant="secondary" size="icon" onClick={() => setOpen(true)} aria-label={t("set")} title={t("set")} data-testid="price-alert-open"><BellPlus /></Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent title={t("setFor", { symbol })} description={t("current", { price: formatUsd(priceUsd, locale) })}>
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-2">
              {quick.map((q) => <Button key={q.p} size="sm" variant="ghost" className="border border-border" onClick={() => setTarget(fmt(q.v))}>{q.p > 0 ? "+" : ""}{q.p}%</Button>)}
            </div>
            <Field label={t("target")} htmlFor="pa-target" hint={pct != null ? t(pct > 0 ? "whenAbove" : "whenBelow", { pct: Math.abs(pct).toFixed(2) }) : undefined}>
              <Input id="pa-target" value={target} onChange={(e) => setTarget(e.target.value)} inputMode="decimal" placeholder={fmt(priceUsd)} dir="ltr" data-testid="price-alert-target" />
            </Field>
            <Notice tone="neutral">{t("note")}</Notice>
            <StillNeeded items={[[!valid, t("target")]]} />
            <Button variant="metal" loading={busy} disabled={!valid} data-testid="price-alert-save" onClick={async () => {
              setBusy(true);
              try { await api("/api/price-alerts", { method: "POST", json: { assetId, targetUsd: n } }); toast.success(t("created")); setOpen(false); setTarget(""); }
              catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
            }}><BellRing /> {t("create")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** List of the user's alerts (active first) with delete. */
export function PriceAlertsCard() {
  const t = useTranslations("alerts");
  const locale = useLocale();
  const [deleting, setDeleting] = useState<string | null>(null);
  const { data, error, loading, refresh } = useApi<{ alerts: PriceAlert[] }>("/api/price-alerts", { refreshMs: 60_000 });
  return (
    <Card className="mt-6">
      <CardHeader><div><CardTitle>{t("title")}</CardTitle><CardDescription className="mt-1">{t("desc")}</CardDescription></div></CardHeader>
      <CardContent>
        {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading && !data ? <Skeleton className="h-24" /> : !data?.alerts.length ? (
          <EmptyState icon={<BellPlus className="size-5" />} title={t("empty")} description={t("emptyDesc")} action={<Button variant="secondary" asChild><Link href="/app/market">{t("browse")}</Link></Button>} />
        ) : (
          <ul className="space-y-2" data-testid="price-alerts">
            {data.alerts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-xl border border-border p-3">
                <span className={a.direction === "above" ? "text-positive" : "text-negative"}>{a.direction === "above" ? <TrendingUp className="size-5" /> : <TrendingDown className="size-5" />}</span>
                <Link href={`/app/market/${encodeURIComponent(a.assetId)}`} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{a.symbol} {t(a.direction === "above" ? "above" : "below")} <span className="tabular" dir="ltr">{formatUsd(a.targetUsd, locale)}</span></p>
                  <p className="text-xs text-fg-muted">{a.active ? t("createdAt", { price: formatUsd(a.basePrice, locale), time: timeAgo(a.createdAt, locale) }) : t("firedAt", { price: formatUsd(a.firedPrice, locale), time: timeAgo(a.triggeredAt!, locale) })}</p>
                </Link>
                {a.active ? <Badge tone="signal">{t("active")}</Badge> : <Badge tone="positive">{t("fired")}</Badge>}
                <Button size="icon" variant="ghost" aria-label={t("delete")} loading={deleting === a.id} disabled={!!deleting} onClick={async () => { setDeleting(a.id); try { await api(`/api/price-alerts/${a.id}`, { method: "DELETE" }); await refresh(); } catch (e) { toast.error((e as Error).message); } finally { setDeleting(null); } }}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
