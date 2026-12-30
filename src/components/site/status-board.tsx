"use client";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2, AlertTriangle, XCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber, timeAgo } from "@/lib/utils";

type Check = { key: string; state: "operational" | "degraded" | "down"; latencyMs: number | null; detail?: string };
const ICON = { operational: CheckCircle2, degraded: AlertTriangle, down: XCircle };
const COLOR = { operational: "text-positive", degraded: "text-warning", down: "text-negative" };

export function StatusBoard() {
  const t = useTranslations("site.status");
  const locale = useLocale();
  const { data, error, stale, loading, refresh } = useApi<{ checks: Check[]; checkedAt: string }>("/api/status", { refreshMs: 30_000 });
  // Old checks must not stand here as the present state.
  const down = error ?? stale;
  if (down) return <div className="mt-10"><ErrorState message={down.message} onRetry={refresh} /></div>;
  return (
    <div className="mt-10">
      <div className="mb-3 flex items-center justify-between text-xs text-fg-subtle">
        <span>{data ? t("checkedAt", { time: timeAgo(data.checkedAt, locale) }) : t("checking")}</span>
        <Button size="sm" variant="ghost" onClick={refresh} disabled={loading}><RefreshCw className={loading ? "animate-spin" : ""} /> {t("refresh")}</Button>
      </div>
      {!data ? <Skeleton className="h-[472px] rounded-2xl sm:h-[400px]" /> : (
        <ul className="divide-y divide-border rounded-2xl border border-border">
          {data.checks.map((c) => {
            const I = ICON[c.state];
            return (
              <li key={c.key} className="flex items-center gap-3 px-5 py-4">
                <I className={`size-5 shrink-0 ${COLOR[c.state]}`} aria-hidden />
                <span className="flex-1 font-medium">{t(`services.${c.key}`)}</span>
                {c.key.startsWith("rpc") && c.detail && c.state !== "down" && <span className="hidden text-xs tabular text-fg-subtle sm:inline">{t("slot", { slot: Number(c.detail).toLocaleString(locale) })}</span>}
                {c.key.startsWith("copyExecutor") && /^\d+$/.test(c.detail ?? "") && <span className="text-xs tabular text-fg-subtle">{t("balance", { sol: (Number(c.detail) / 1e9).toLocaleString(locale, { maximumFractionDigits: 4 }) })}</span>}
                {c.latencyMs != null && <span className="text-xs tabular text-fg-subtle">{t("latency", { ms: formatNumber(c.latencyMs, locale) })}</span>}
                <span className={`text-sm ${COLOR[c.state]}`}>{t(c.state)}</span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-xs text-fg-subtle">{t("note")}</p>
    </div>
  );
}
