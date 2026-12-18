"use client";
/**
 * Transaction Center: every transaction OZRAN recorded for the signed-in user, newest first. The status badge is the
 * server's record. For records still "pending", the user can ask the chain directly; that answer is shown next to the
 * record and labelled as a live check, so the two are never confused.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { ExternalLink, History, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/client/api";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber } from "@/lib/utils";
import { PnlCard } from "./pnl-card";

type Status = "prepared" | "pending" | "confirmed" | "failed" | "expired";
type Item = {
  id: string; source: string; kind: string; status: Status; network: "devnet" | "mainnet"; signature: string | null; wallet: string; at: string;
  networkFeeLamports: string | null; platformFeeLamports: string | null; creatorFeeLamports: string | null; summary: Record<string, string | null>; error: string | null;
};
type Page = { items: Item[]; nextBefore: string | null };
type Live = { state: "checking" } | { state: "found"; status: string; err: boolean } | { state: "notFound" } | { state: "unavailable" };

const tone: Record<Status, "positive" | "warning" | "negative" | "neutral" | "signal"> = { confirmed: "positive", pending: "warning", prepared: "neutral", failed: "negative", expired: "neutral" };
const STATUSES: (Status | "all")[] = ["all", "confirmed", "pending", "failed", "prepared", "expired"];
const KINDS = ["all", "token_create", "curve_buy", "curve_sell", "swap", "other"] as const;
const KNOWN_KINDS = new Set(["token_create", "curve_buy", "curve_sell", "swap"]);
const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

/** Asks the chain for the signature's status through OZRAN's RPC proxy. Never changes the stored record. */
async function chainStatus(network: string, signature: string): Promise<Live> {
  try {
    const r = await fetch(`/api/rpc/${network}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[signature], { searchTransactionHistory: true }] }),
    });
    if (!r.ok) return { state: "unavailable" };
    const j = (await r.json()) as { result?: { value?: ({ confirmationStatus?: string; err: unknown } | null)[] } };
    const v = j.result?.value?.[0];
    if (v === undefined) return { state: "unavailable" };
    if (v === null) return { state: "notFound" };
    return { state: "found", status: v.confirmationStatus ?? "processed", err: v.err != null };
  } catch {
    return { state: "unavailable" };
  }
}

export function TxCenter() {
  const t = useTranslations("txCenter");
  const locale = useLocale();
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("all");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("all");
  const [live, setLive] = useState<Record<string, Live>>({});

  const load = useCallback(async (before?: string) => {
    if (before) setMore(true); else setLoading(true);
    setError(null);
    try {
      const page = await api<Page>(`/api/me/transactions${before ? `?before=${encodeURIComponent(before)}` : ""}`);
      setItems((prev) => {
        if (!before) return page.items;
        const ids = new Set(prev.map((i) => i.id));
        return [...prev, ...page.items.filter((i) => !ids.has(i.id))];
      });
      setNext(page.nextBefore);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false); setMore(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first page load on mount
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => items.filter((i) =>
    (status === "all" || i.status === status) && (kind === "all" || (kind === "other" ? !KNOWN_KINDS.has(i.kind) : i.kind === kind))), [items, status, kind]);

  const check = async (i: Item) => {
    if (!i.signature) return;
    setLive((m) => ({ ...m, [i.id]: { state: "checking" } }));
    const r = await chainStatus(i.network, i.signature);
    setLive((m) => ({ ...m, [i.id]: r }));
  };

  const sol = (l: string | null) => (l == null ? null : `${formatNumber(Number(l) / 1e9, locale, { maxFrac: 6 })} SOL`);
  const when = (d: string) => new Date(d).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const kindLabel = (k: string) => (KNOWN_KINDS.has(k) ? t(`kind.${k}`) : k.replace(/_/g, " "));

  if (error && !items.length) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div className="grid gap-4" data-testid="tx-center">
      <PnlCard />
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs text-fg-muted">{t("filterStatus")}
          <select data-testid="tx-filter-status" value={status} onChange={(e) => setStatus(e.target.value as Status | "all")} className="h-10 min-w-36 rounded-lg border border-border bg-surface px-2 text-sm text-fg">
            {STATUSES.map((s) => <option key={s} value={s}>{s === "all" ? t("all") : t(`status.${s}`)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-fg-muted">{t("filterKind")}
          <select data-testid="tx-filter-kind" value={kind} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])} className="h-10 min-w-36 rounded-lg border border-border bg-surface px-2 text-sm text-fg">
            {KINDS.map((k) => <option key={k} value={k}>{k === "all" ? t("all") : k === "other" ? t("kindOther") : t(`kind.${k}`)}</option>)}
          </select>
        </label>
        <Button variant="secondary" onClick={() => void load()} disabled={loading} className="ms-auto"><RefreshCw className={loading ? "animate-spin" : ""} /> {t("refresh")}</Button>
      </div>
      <p className="text-xs text-fg-subtle">{t("note")}</p>

      {loading && !items.length ? <div className="grid gap-2">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-20" />)}</div>
        : !shown.length ? <EmptyState icon={<History className="size-5" />} title={items.length ? t("noMatchTitle") : t("emptyTitle")} description={items.length ? t("noMatch") : t("empty")} />
        : (
          <ul className="grid gap-2" aria-live="polite">
            <AnimatePresence initial={false}>
              {shown.map((i) => {
                const l = live[i.id];
                const fees = [[t("networkFee"), sol(i.networkFeeLamports)], [t("platformFee"), sol(i.platformFeeLamports)], [t("creatorFee"), sol(i.creatorFeeLamports)]].filter(([, v]) => v) as [string, string][];
                const subject = i.summary.symbol ?? (i.summary.mint ? short(i.summary.mint) : null);
                return (
                  <motion.li key={i.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} data-testid="tx-item" data-status={i.status}>
                    <Card>
                      <CardContent className="grid gap-2 p-3 text-sm sm:p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{kindLabel(i.kind)}{subject && <span className="ms-1.5 text-fg-muted">{subject}</span>}</span>
                          <span className="flex flex-wrap items-center gap-1.5"><Badge>{i.network}</Badge><Badge tone={tone[i.status]}>{t(`status.${i.status}`)}</Badge></span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
                          <time dateTime={i.at}>{when(i.at)}</time>
                          <span className="font-mono" dir="ltr">{t("wallet")}: {short(i.wallet)}</span>
                          {i.signature && <a className="inline-flex min-h-6 items-center gap-1 underline" href={explorerUrl("tx", i.signature, i.network)} target="_blank" rel="noreferrer"><span dir="ltr" className="font-mono">{short(i.signature)}</span> <ExternalLink className="size-3" aria-hidden /><span className="sr-only">{t("explorer")}</span></a>}
                        </div>
                        {!!fees.length && <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">{fees.map(([k, v]) => <div key={k} className="flex gap-1"><dt className="text-fg-subtle">{k}:</dt><dd className="tabular" dir="ltr">{v}</dd></div>)}</dl>}
                        {i.error && <p className="break-all text-xs text-negative">{i.error.slice(0, 240)}</p>}
                        {i.status === "pending" && i.signature && (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Button size="sm" variant="outline" onClick={() => void check(i)} disabled={l?.state === "checking"} data-testid="tx-check">{t("checkChain")}</Button>
                            {l && l.state !== "checking" && (
                              <span data-testid="tx-live" className="text-fg-muted">{t("liveLabel")}: {
                                l.state === "found" ? (l.err ? t("liveFailed") : t("liveFound", { status: l.status })) : l.state === "notFound" ? t("liveNotFound") : t("liveUnavailable")
                              }</span>
                            )}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      {error && !!items.length && <p className="text-sm text-negative">{error}</p>}
      {next && <Button variant="secondary" onClick={() => void load(next)} loading={more} className="justify-self-center" data-testid="tx-more">{t("loadMore")}</Button>}
    </div>
  );
}
