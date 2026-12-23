"use client";
import { Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { partMissing } from "@/components/ui/part-missing";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { BadgeCheck, CandlestickChart, ExternalLink, History, ListOrdered, Repeat, ScanSearch } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ChangePill, ErrorState, Skeleton } from "@/components/ui/misc";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { PoolsTable } from "@/components/market/pools-table";
import { RecentTrades } from "@/components/market/trades-table";
import { useApi } from "@/lib/client/use-fetch";
import { useUsd } from "@/lib/client/use-usd";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { NATIVE_MINT } from "@/lib/solana/constants";
import type { TradeMark } from "@/lib/market/chart-tools";
import type { MarketPair, MarketToken, Timeframe } from "@/lib/market/types";
import { cn, formatNumber } from "@/lib/utils";
import { TokenSelect, toTradeToken, type TradeToken } from "./token-select";
import { SOL } from "./swap-form";
import { SwapPanel } from "./swap-panel";
import { TradeSafety } from "./trade-safety";
import { marketOf } from "@/lib/trade/market-of";

const PriceChart = dynamic(() => import("@/components/market/price-chart").then((m) => m.PriceChart).catch(partMissing), { ssr: false, loading: () => <Skeleton className="h-[27rem]" /> });

type Market = { token: MarketToken; pairs: MarketPair[]; pairsAvailable: boolean; timeframes: Timeframe[] };
type View = "trade" | "chart" | "activity";

const WIDE = "(min-width: 1024px)";
const useWide = () => useSyncExternalStore(
  (cb) => { const m = window.matchMedia(WIDE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
  () => window.matchMedia(WIDE).matches, () => false,
);

/** Reports the page's query string. Alone in its Suspense boundary, so the rest of the page is in the first HTML. */
function LinkReader({ onChange }: { onChange: (query: string) => void }) {
  const query = useSearchParams().toString();
  useEffect(() => { onChange(query); }, [query, onChange]);
  return null;
}

/**
 * The Trade page: market on one side, order form on the other. On a phone the three parts are tabs, and the parts that
 * are not shown load nothing. Market figures are always Mainnet data; on Devnet the page says so next to them.
 */
export function TradeTerminal() {
  const t = useTranslations("trade.terminal");
  const { network } = useNetwork();
  const { user } = useAuth();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const params = useMemo(() => new URLSearchParams(query), [query]);
  const wide = useWide();
  const linked = params.get("output");
  const [view, setView] = useState<View>("trade");
  const [list, setList] = useState<"trades" | "pools">("trades");
  const [picked, setPicked] = useState<TradeToken | null>(null);
  const [pair, setPair] = useState<string | null>(null);
  const mint = (network === "mainnet" ? pair : null) ?? picked?.mint ?? (linked && isValidSolanaAddress(linked) ? linked : NATIVE_MINT);
  const showMarket = wide || view !== "trade";
  const feed = useApi<Market>(showMarket ? `/api/market/token/${mint}` : null, { refreshMs: 30_000 });
  const market = feed.data?.token.id === mint ? feed.data : null;

  const mine = useApi<{ items: { inputMint: string; outputMint: string; createdAt: string }[] }>(user && showMarket ? `/api/trade/history?mint=${mint}` : null);
  const marks = useMemo<TradeMark[] | undefined>(() => mine.data?.items.map((x) => ({ time: Math.floor(Date.parse(x.createdAt) / 1000), side: x.outputMint === mint ? "buy" : "sell" })), [mine.data, mint]);

  const onPair = useCallback((from: string, to: string) => setPair(marketOf(from, to)), [setPair]);
  const pick = (tk: TradeToken) => {
    setPicked(tk);
    // On Mainnet the form follows the chosen market through the same link a token page uses.
    if (network === "mainnet" && tk.mint !== NATIVE_MINT) router.replace(`/app/trade?output=${tk.mint}`, { scroll: false });
  };

  const tabs = [["trade", Repeat, t("tabTrade")], ["chart", CandlestickChart, t("tabChart")], ["activity", ListOrdered, t("tabActivity")]] as const;
  return (
    <div data-testid="terminal">
      <Suspense fallback={null}><LinkReader onChange={setQuery} /></Suspense>
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface/60 p-1 lg:hidden" role="group" aria-label={t("views")}>
        {tabs.map(([k, Icon, label]) => (
          <button key={k} type="button" aria-pressed={view === k} data-testid={`terminal-${k}`} onClick={() => setView(k)} className={cn("flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-medium", view === k ? "bg-surface-3 text-fg" : "text-fg-muted")}><Icon className="size-4" aria-hidden /> {label}</button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] lg:items-start">
        <div className={cn("min-w-0 space-y-4 lg:block", view === "trade" && "hidden")}>
          {/* First HTML and phones: nothing is loaded; a wide screen keeps the room, so the form does not jump. */}
          {!showMarket && <Skeleton className="hidden h-[42rem] lg:block" />}
          {showMarket && (
            <>
              <MarketBar market={market} loading={!feed.error} value={market ? toTradeToken(market.token) : picked ?? (mint === NATIVE_MINT ? SOL : null)} onPick={pick} devnet={network !== "mainnet"} />
              <Card className={cn("lg:block", view === "activity" && "hidden")} data-testid="terminal-market"><CardContent>
                {market ? <PriceChart assetId={mint} timeframes={market.timeframes} height={380} marks={marks} /> : feed.error ? <ErrorState message={feed.error.message} onRetry={feed.refresh} /> : <Skeleton className="h-[27rem]" />}
              </CardContent></Card>
              <Card className={cn("overflow-hidden lg:block", view === "chart" && "hidden")} data-testid="terminal-list">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-2">
                  <div className="flex gap-1" role="group" aria-label={t("tabActivity")}>
                    {(["trades", "pools"] as const).map((k) => <button key={k} type="button" aria-pressed={list === k} data-testid={`terminal-list-${k}`} onClick={() => setList(k)} className={cn("min-h-9 rounded-lg px-3 text-sm font-medium", list === k ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>{t(k === "trades" ? "recentTrades" : "pools")}</button>)}
                  </div>
                  <Button size="sm" variant="ghost" asChild><Link href="/app/trade/history"><History /> {t("myTrades")}</Link></Button>
                </div>
                {(wide || view === "activity") && (list === "trades" ? <RecentTrades key={mint} mint={mint} /> : market ? <PoolsTable pairs={market.pairs} available={market.pairsAvailable} /> : <Skeleton className="m-4 h-64" />)}
              </Card>
            </>
          )}
        </div>
        <div className={cn("min-w-0 lg:block", view !== "trade" && "hidden")} data-testid="terminal-form"><SwapPanel key={params.get("mint") ?? ""} link={params} onPair={onPair} /><TradeSafety className="mt-4" /></div>
      </div>
    </div>
  );
}

function MarketBar({ market, loading, value, onPick, devnet }: { market: Market | null; loading: boolean; value: TradeToken | null; onPick: (t: TradeToken) => void; devnet: boolean }) {
  const t = useTranslations("trade.terminal");
  const m = useTranslations("market");
  const locale = useLocale();
  const usd = useUsd();
  const k = market?.token;
  const wait = loading ? <Skeleton className="h-5 w-16" /> : "—";
  const facts: [string, React.ReactNode][] = [
    [m("liquidity"), k ? usd(k.liquidity, { compact: true }) : wait],
    [m("volume24h"), k ? usd(k.volume24h, { compact: true }) : wait],
    [m("marketCap"), k ? usd(k.marketCap, { compact: true }) : wait],
    [m("holders"), k ? formatNumber(k.holders, locale, { compact: true }) : wait],
  ];
  return (
    <Card data-testid="terminal-bar"><CardContent className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <TokenSelect value={value} onChange={onPick} />
        <div className="flex items-baseline gap-2.5">
          <span className="font-display text-2xl font-semibold tabular" dir="ltr">{k ? usd(k.priceUsd) : wait}</span>
          {k && <span className="text-sm"><ChangePill value={k.change24h} locale={locale} /></span>}
        </div>
        {k?.verified && <Badge tone="signal"><BadgeCheck /> {t("verified")}</Badge>}
        {k && <div className="ms-auto flex gap-1">
          <Button size="sm" variant="ghost" asChild><Link href={`/app/market/${k.id}`}><ExternalLink /> {t("details")}</Link></Button>
          <Button size="sm" variant="ghost" asChild><Link href={`/app/scanner/token?address=${k.id}`}><ScanSearch /> {t("scan")}</Link></Button>
        </div>}
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-t border-border pt-4 sm:grid-cols-4">
        {facts.map(([label, v]) => <div key={label}><dt className="text-xs text-fg-subtle">{label}</dt><dd className="mt-0.5 text-sm font-medium tabular" dir="auto">{v}</dd></div>)}
      </dl>
      {devnet && <p className="text-xs leading-relaxed text-fg-muted" data-testid="terminal-devnet">{t("devnetNote")}</p>}
    </CardContent></Card>
  );
}
