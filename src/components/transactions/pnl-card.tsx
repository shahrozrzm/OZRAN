"use client";
/**
 * Profit and loss in SOL from OZRAN's verified trade records (server: src/lib/server/pnl.ts, method:
 * src/lib/trade/pnl.ts). Unrealized P&L uses a real price only: the curve's indexed reserves (from the server) or,
 * for a migrated curve, the Raydium pool read live here. With no price it says "unknown".
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Connection, PublicKey } from "@solana/web3.js";
import { TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/client/api";
import { cn, formatNumber, fromBaseUnits } from "@/lib/utils";
import { decodePool, loadPoolState } from "@/lib/solana/cpmm";
import { unrealized } from "@/lib/trade/pnl";

type Network = "devnet" | "mainnet";
type Price = { source: "curve"; solReserve: string; tokenReserve: string; at: string } | { source: "pool"; pool: string } | null;
type Row = {
  network: Network; mint: string; symbol: string | null; decimals: number | null; buys: number; sells: number;
  held: string; cost: string; realized: string; spent: string; received: string; unrealized: string | null; price: Price; incomplete: boolean;
};
type Data = { rows: Row[]; truncated: boolean };
/** Live pool reads: lamports of unrealized P&L, or null when the pool could not be read. */
type PoolResult = Record<string, string | null>;

const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

async function poolUnrealized(row: Row): Promise<string | null> {
  if (row.price?.source !== "pool") return null;
  try {
    const connection = new Connection(`${window.location.origin}/api/rpc/${row.network}`, "confirmed");
    const key = new PublicKey(row.price.pool);
    const info = await connection.getAccountInfo(key, "confirmed");
    if (!info) return null;
    const state = await loadPoolState(connection, decodePool(key, info.data, row.network));
    if (!state) return null;
    const u = unrealized({ held: BigInt(row.held), cost: BigInt(row.cost) }, { solReserve: state.reserveSol, tokenReserve: state.reserveToken });
    return u == null ? null : u.toString();
  } catch {
    return null;
  }
}

export function PnlCard() {
  const t = useTranslations("txCenter.pnl");
  const tt = useTranslations("trade");
  const locale = useLocale();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pools, setPools] = useState<PoolResult>({});

  const load = useCallback(async () => {
    setError(null);
    try {
      const d = await api<Data>("/api/me/pnl");
      setData(d);
      const live = d.rows.filter((r) => r.price?.source === "pool");
      const results = await Promise.all(live.map(async (r) => [`${r.network}:${r.mint}`, await poolUnrealized(r)] as const));
      setPools(Object.fromEntries(results));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first load on mount
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (data?.rows ?? []).map((r) => {
    const key = `${r.network}:${r.mint}`;
    return { ...r, unrealized: r.price?.source === "pool" ? (pools[key] ?? null) : r.unrealized };
  }), [data, pools]);
  const networks = useMemo(() => [...new Set(rows.map((r) => r.network))], [rows]);

  const sol = (lamports: bigint, signed = false) => {
    const s = `${formatNumber(Math.abs(Number(lamports)) / 1e9, locale, { maxFrac: 4 })} SOL`;
    if (!signed) return s;
    return lamports > 0n ? `+${s}` : lamports < 0n ? `−${s}` : s;
  };
  const toneOf = (v: bigint | null) => (v == null || v === 0n ? "text-fg-muted" : v > 0n ? "text-positive" : "text-negative");
  const priceLabel = (r: Row, u: bigint | null) =>
    r.price?.source === "curve" ? t("priceCurve", { time: new Date(r.price.at).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) })
      : r.price?.source === "pool" ? (u == null ? t("pricePoolFailed") : t("pricePool"))
      : t("priceNone");
  const tokens = (r: Row) => (r.decimals == null ? `${r.held} ${tt("baseUnits")}` : formatNumber(Number(fromBaseUnits(r.held, r.decimals)), locale, { maxFrac: 4 }));

  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <Card data-testid="pnl">
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="size-4" aria-hidden /> {t("title")}</CardTitle></CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {!data ? <Skeleton className="h-24" />
          : !rows.length ? <p className="text-fg-muted" data-testid="pnl-empty">{t("empty")}</p>
          : networks.map((net) => {
            const list = rows.filter((r) => r.network === net);
            const realized = list.reduce((s, r) => s + BigInt(r.realized), 0n);
            const known = list.filter((r) => r.unrealized != null);
            const unreal = known.reduce((s, r) => s + BigInt(r.unrealized!), 0n);
            const missing = list.length - known.length;
            const costHeld = list.reduce((s, r) => s + BigInt(r.cost), 0n);
            return (
              <section key={net} className="grid gap-3" data-testid={`pnl-${net}`} aria-labelledby={`pnl-h-${net}`}>
                <h3 id={`pnl-h-${net}`} className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-fg-muted"><Badge>{net}</Badge> {net === "devnet" ? t("devnetNote") : null}</h3>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div><dt className="text-xs text-fg-subtle">{t("realized")}</dt><dd className={cn("tabular font-medium", toneOf(realized))} data-testid="pnl-realized"><span dir="ltr">{sol(realized, true)}</span></dd></div>
                  <div><dt className="text-xs text-fg-subtle">{t("unrealized")}</dt><dd className={cn("tabular font-medium", toneOf(known.length ? unreal : null))} data-testid="pnl-unrealized"><span dir="ltr">{known.length ? sol(unreal, true) : t("unknown")}{missing > 0 && known.length > 0 ? " *" : ""}</span></dd></div>
                  <div><dt className="text-xs text-fg-subtle">{t("costHeld")}</dt><dd className="tabular"><span dir="ltr">{sol(costHeld)}</span></dd></div>
                  <div><dt className="text-xs text-fg-subtle">{t("spentReceived")}</dt><dd className="tabular"><span dir="ltr">{sol(list.reduce((s, r) => s + BigInt(r.spent), 0n))} / {sol(list.reduce((s, r) => s + BigInt(r.received), 0n))}</span></dd></div>
                </dl>
                {missing > 0 && <p className="text-xs text-fg-subtle">{known.length ? `* ${t("unknownPartly", { n: missing })}` : t("unknownAll")}</p>}
                {/* Phones: one card per token, so no column is pushed off screen. Wider screens: the table below. */}
                <ul className="grid gap-2 sm:hidden" aria-label={t("tableCaption", { network: net })}>
                  {list.map((r) => {
                    const u = r.unrealized == null ? null : BigInt(r.unrealized);
                    const re = BigInt(r.realized);
                    return (
                      <li key={r.mint} className="rounded-lg border border-border/60 p-3" data-testid="pnl-item">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-medium">{r.symbol ?? <span className="font-mono" dir="ltr">{short(r.mint)}</span>}</span>
                          <span className="text-[11px] text-fg-subtle">{t("trades", { buys: r.buys, sells: r.sells })}</span>
                        </div>
                        {r.incomplete && <p className="mt-0.5 text-[11px] text-warning">{t("incomplete")}</p>}
                        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                          <div><dt className="text-fg-subtle">{t("held")}</dt><dd className="tabular"><span dir="ltr">{tokens(r)}</span></dd></div>
                          <div><dt className="text-fg-subtle">{t("costHeld")}</dt><dd className="tabular"><span dir="ltr">{sol(BigInt(r.cost))}</span></dd></div>
                          <div><dt className="text-fg-subtle">{t("realized")}</dt><dd className={cn("tabular", toneOf(re))}><span dir="ltr">{sol(re, true)}</span></dd></div>
                          <div><dt className="text-fg-subtle">{t("unrealized")}</dt><dd className={cn("tabular", toneOf(u))}><span dir="ltr">{u == null ? t("unknown") : sol(u, true)}</span></dd></div>
                        </dl>
                        {BigInt(r.held) > 0n && <p className="mt-1.5 text-[11px] text-fg-subtle">{priceLabel(r, u)}</p>}
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:block" tabIndex={0} role="region" aria-label={t("tableCaption", { network: net })}>
                  <table className="w-full min-w-[36rem] text-xs">
                    <caption className="sr-only">{t("tableCaption", { network: net })}</caption>
                    <thead className="text-fg-subtle">
                      <tr className="border-b border-border text-start">
                        <th scope="col" className="py-1.5 text-start font-normal">{t("token")}</th>
                        <th scope="col" className="py-1.5 text-end font-normal">{t("held")}</th>
                        <th scope="col" className="py-1.5 text-end font-normal">{t("costHeld")}</th>
                        <th scope="col" className="py-1.5 text-end font-normal">{t("realized")}</th>
                        <th scope="col" className="py-1.5 text-end font-normal">{t("unrealized")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((r) => {
                        const u = r.unrealized == null ? null : BigInt(r.unrealized);
                        const re = BigInt(r.realized);
                        return (
                          <tr key={r.mint} className="border-b border-border/50 align-top" data-testid="pnl-row">
                            <th scope="row" className="py-2 text-start font-medium">
                              <span>{r.symbol ?? <span className="font-mono" dir="ltr">{short(r.mint)}</span>}</span>
                              <span className="block text-[11px] font-normal text-fg-subtle">{t("trades", { buys: r.buys, sells: r.sells })}</span>
                              {r.incomplete && <span className="mt-0.5 block text-[11px] font-normal text-warning" title={t("incompleteHint")}>{t("incomplete")}</span>}
                            </th>
                            <td className="py-2 text-end tabular" dir="ltr">{tokens(r)}</td>
                            <td className="py-2 text-end tabular" dir="ltr">{sol(BigInt(r.cost))}</td>
                            <td className={cn("py-2 text-end tabular", toneOf(re))} dir="ltr">{sol(re, true)}</td>
                            <td className={cn("py-2 text-end tabular", toneOf(u))}>
                              <span dir="ltr">{u == null ? t("unknown") : sol(u, true)}</span>
                              {BigInt(r.held) > 0n && <span className="block text-[11px] text-fg-subtle">{priceLabel(r, u)}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        {data && !!rows.length && rows.some((r) => r.incomplete) && <p className="text-xs text-fg-subtle">{t("incompleteHint")}</p>}
        {data?.truncated && <p className="text-xs text-warning">{t("truncated")}</p>}
        <p className="text-xs text-fg-subtle">{t("note")}</p>
      </CardContent>
    </Card>
  );
}
