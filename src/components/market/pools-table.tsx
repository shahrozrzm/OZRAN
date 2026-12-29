"use client";
import { useLocale, useTranslations } from "next-intl";
import { useUsd } from "@/lib/client/use-usd";
import { formatNumber, safeHref } from "@/lib/utils";
import type { MarketPair } from "@/lib/market/types";

/** The token's trading pairs, as DexScreener lists them. */
export function PoolsTable({ pairs, available }: { pairs: MarketPair[]; available: boolean }) {
  const t = useTranslations("market");
  const td = useTranslations("market.detail");
  const locale = useLocale();
  const usd = useUsd();
  if (!available) return <p className="p-5 text-sm text-fg-muted">{td("pairsUnavailable")}</p>;
  if (!pairs.length) return <p className="p-5 text-sm text-fg-muted">{td("noPairs")}</p>;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={td("pairs")}>
      <table className="w-full min-w-[640px] text-sm" data-testid="pools-table">
        <thead className="border-b border-border text-xs text-fg-subtle"><tr>
          <th scope="col" className="px-5 py-2.5 text-start font-medium">{td("dex")}</th><th scope="col" className="px-3 py-2.5 text-start font-medium">{td("pair")}</th>
          <th scope="col" className="px-3 py-2.5 text-end font-medium">{t("price")}</th><th scope="col" className="px-3 py-2.5 text-end font-medium">{t("liquidity")}</th>
          <th scope="col" className="px-3 py-2.5 text-end font-medium">{t("volume24h")}</th><th scope="col" className="px-5 py-2.5 text-end font-medium">{td("buys")} / {td("sells")}</th>
        </tr></thead>
        <tbody>
          {pairs.slice(0, 12).map((p) => (
            <tr key={p.pairAddress} className="border-b border-border last:border-0 hover:bg-surface-2/60">
              <td className="px-5 py-2.5 capitalize"><a href={safeHref(p.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="hover:text-accent">{p.dex}</a></td>
              <td className="px-3 py-2.5" dir="ltr">{p.baseSymbol}/{p.quoteSymbol}</td>
              <td className="px-3 py-2.5 text-end tabular" dir="ltr">{usd(p.priceUsd)}</td>
              <td className="px-3 py-2.5 text-end tabular" dir="ltr">{usd(p.liquidityUsd, { compact: true })}</td>
              <td className="px-3 py-2.5 text-end tabular" dir="ltr">{usd(p.volume24h, { compact: true })}</td>
              <td className="px-5 py-2.5 text-end tabular"><span className="text-positive">{formatNumber(p.buys24h, locale)}</span> / <span className="text-negative">{formatNumber(p.sells24h, locale)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
