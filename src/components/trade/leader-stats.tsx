"use client";
import { useLocale, useTranslations } from "next-intl";
import { Info } from "lucide-react";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import type { LeaderStats as Stats } from "@/lib/copy-trade/stats";
import { cn, fromBaseUnits } from "@/lib/utils";

type Res = { scanned: number; stats: Stats; readAt: string };

function duration(sec: number, t: ReturnType<typeof useTranslations>) {
  if (sec < 3600) return t("mins", { n: Math.max(1, Math.round(sec / 60)) });
  if (sec < 86_400) return t("hours", { n: Math.round(sec / 3600) });
  return t("days", { n: Math.round(sec / 86_400) });
}

/** A wallet's recent on-chain track record. Every figure is computed from its own transactions; nothing is estimated. */
export function LeaderStats({ address, network }: { address: string; network: "devnet" | "mainnet" }) {
  const t = useTranslations("copyTrade.stats");
  const locale = useLocale();
  const { data, error, refresh } = useApi<Res>(`/api/copy-trade/leader?address=${address}&network=${network}`);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-40" />;
  const s = data.stats;
  const nf = (n: number) => n.toLocaleString(locale);
  const sol = (l: string) => Number(fromBaseUnits(l, 9)).toLocaleString(locale, { maximumFractionDigits: 3 });
  const realized = BigInt(s.realizedLamports);
  const date = (sec: number) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(sec * 1000));
  const cells = [
    { k: "trades", v: nf(s.trades), sub: t("buysSells", { buys: s.buys, sells: s.sells }) },
    { k: "winRate", v: s.winRate == null ? "—" : `${nf(Math.round(s.winRate * 100))}%`, sub: t("closedOf", { wins: s.wins, closed: s.closed }) },
    { k: "realized", v: s.closed ? `${realized > 0n ? "+" : ""}${sol(s.realizedLamports)} SOL` : "—", tone: s.closed ? (realized > 0n ? "text-positive" : realized < 0n ? "text-negative" : "") : "" },
    { k: "hold", v: s.avgHoldSec == null ? "—" : duration(s.avgHoldSec, t) },
    { k: "volume", v: `${sol(s.boughtLamports)} SOL` },
    { k: "tokens", v: nf(s.tokens) },
  ];
  return (
    <div data-testid="leader-stats">
      {!s.trades ? <p className="py-6 text-center text-sm text-fg-muted">{t("none", { n: data.scanned })}</p> : (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 [&>*]:min-w-0">
            {cells.map((c) => (
              <div key={c.k} className="rounded-xl border border-border bg-surface-2/40 p-3">
                <dt className="text-[11px] text-fg-subtle">{t(c.k)}</dt>
                <dd className={cn("mt-1 truncate font-display text-lg font-semibold tabular", c.tone)}><bdi dir="ltr">{c.v}</bdi></dd>
                {c.sub && <dd className="truncate text-[11px] text-fg-muted">{c.sub}</dd>}
              </div>
            ))}
          </dl>
          {s.from && s.to && <p className="mt-3 text-[11px] text-fg-subtle">{t("window", { n: data.scanned, from: date(s.from), to: date(s.to) })}</p>}
        </>
      )}
      <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-fg-subtle"><Info className="mt-0.5 size-3.5 shrink-0" />{t("note")}</p>
    </div>
  );
}
