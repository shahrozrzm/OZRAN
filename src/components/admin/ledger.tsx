"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { RefundButton, RefundLines, type Payment } from "@/components/receipts/refunds";
import { useApi } from "@/lib/client/use-fetch";
import { parseReceiptNo, receiptNo } from "@/lib/finance/receipt-no";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, shortAddress } from "@/lib/utils";
import { CsvButton, Pager, iso, useMoney } from "./shared";

export type LedgerData = {
  network: "devnet" | "mainnet"; items: (Payment & { feeKey: string; usdValue: string | null })[]; total: number; page: number; pageSize: number; totalLamports: string;
  refunds: { lamports: string; count: number };
  /** Dollars at the time of each payment; `missing` payments have none, because no live price was known then. */
  usd: { value: string | null; missing: number };
};

/** What the payments of a period or a search come to: how many, their value when they were paid, what was paid back. */
export function LedgerSum({ data, total }: { data: LedgerData; total?: boolean }) {
  const t = useTranslations("admin.revenue");
  const locale = useLocale();
  const { sol, usd } = useMoney();
  const n = (v: number) => formatNumber(v, locale);
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1" data-testid="ledger-sum">
      {total && <span className="font-medium text-fg" dir="ltr">{sol(data.totalLamports)}</span>}
      <span>{t("receipts", { n: n(data.total) })}</span>
      {data.network === "mainnet" && data.usd.value && <span>{t("usdTotal", { usd: iso(usd(data.usd.value)) })}{data.usd.missing > 0 && ` (${t("usdMissing", { n: n(data.usd.missing) })})`}</span>}
      {data.refunds.count > 0 && <span className="text-warning">{t("refunded", { amount: iso(sol(data.refunds.lamports)) })}</span>}
    </span>
  );
}

/** Every payment of the chosen period, and a search over all payments by receipt number, wallet or transaction. */
export function Ledger({ network, listed, onPage, text, onText, canRefund, onChange }: { network: LedgerData["network"]; listed: LedgerData; onPage: (page: number) => void; text: string; onText: (text: string) => void; canRefund: boolean; onChange: () => void }) {
  const t = useTranslations("admin.revenue");
  const r = useTranslations("receipts");
  const q = text.trim();
  const number = parseReceiptNo(q);
  // Half an address finds nothing, so nothing is asked for before the text is complete.
  const searching = !!number || q.length >= 32;
  const query = `/api/admin/revenue?${new URLSearchParams({ network: number?.network ?? network, q })}`;
  const [at, setAt] = useState({ query, page: 1 });
  const found = useApi<LedgerData>(searching ? `${query}&page=${at.query === query ? at.page : 1}` : null);
  const data = searching ? found.data : listed;
  const { sol, usd } = useMoney();
  const locale = useLocale();
  const changed = () => { if (searching) found.refresh(); onChange(); };

  return (
    <Card data-testid="ledger">
      <CardHeader className="flex-wrap gap-3">
        <div>
          <CardTitle>{t("ledger")}</CardTitle>
          {searching && data && <p className="mt-1 text-xs text-fg-muted"><LedgerSum data={data} total /></p>}
        </div>
        <div className="flex min-w-64 flex-1 flex-wrap items-center justify-end gap-2 sm:max-w-lg">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
            <Input type="search" className="ps-9" aria-label={t("search")} placeholder={t("search")} maxLength={100} autoComplete="off" spellCheck={false} value={text} onChange={(e) => onText(e.target.value)} data-testid="ledger-search" />
          </div>
          {searching && <CsvButton href={`${query}&format=csv`} />}
        </div>
        {q && !searching && <p className="basis-full text-xs text-fg-subtle">{t("searchHint")}</p>}
      </CardHeader>
      {searching && found.error ? <CardContent><ErrorState message={found.error.message} onRetry={found.refresh} /></CardContent>
        : !data ? <CardContent><Skeleton className="h-24" /></CardContent>
        : !data.items.length ? <CardContent><p className="text-sm text-fg-muted">{searching ? t("notFound") : t("empty")}</p></CardContent> : (
          <ul className="divide-y divide-border border-t border-border text-sm">
            {data.items.map((p) => (
              <li key={p.id} className="grid gap-3 px-5 py-3.5" data-testid="ledger-row">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <div>
                    <p className="font-mono text-xs"><bdi>{receiptNo(p)}</bdi></p>
                    <p className="mt-0.5 text-xs text-fg-muted">{new Date(p.paidAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</p>
                  </div>
                  <div className="min-w-48 flex-1">
                    <p className="[overflow-wrap:anywhere]">{p.description}</p>
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-fg-muted">
                      <span title={p.payerWallet}>{r("payer")} <bdi className="font-mono">{shortAddress(p.payerWallet, 4, 4)}</bdi></span>
                      <a href={explorerUrl("tx", p.signature, p.network)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent">{t("tx")} <ExternalLink className="size-3" /></a>
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="font-medium tabular"><bdi>{sol(p.lamports)}</bdi></p>
                    {p.usdValue && <p className="mt-0.5 text-xs tabular text-fg-muted" title={r("value")}><bdi>{usd(p.usdValue)}</bdi></p>}
                  </div>
                  {canRefund && <RefundButton payment={p} onDone={changed} />}
                </div>
                {p.refunds.length > 0 && <div className="rounded-xl bg-surface-2/60 px-3 py-2"><p className="mb-1 text-xs font-medium">{r("paidBack")}</p><RefundLines refunds={p.refunds} network={p.network} /></div>}
              </li>
            ))}
          </ul>
        )}
      {data && <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={searching ? (page) => setAt({ query, page }) : onPage} />}
    </Card>
  );
}
