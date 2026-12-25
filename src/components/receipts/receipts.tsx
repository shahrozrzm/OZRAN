"use client";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, ExternalLink, LifeBuoy, Printer, ReceiptText, ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { Logo } from "@/components/brand/logo";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, fromBaseUnits } from "@/lib/utils";
import { receiptNo } from "@/lib/finance/receipt-no";
import { RefundLines, type Payment } from "./refunds";

type Receipt = Omit<Payment, "refunds"> & { feeKey: string; mint: string | null; solUsd: string | null; usdValue: string | null; termsVersion: string | null };
type Issuer = { name: string | null; address: string | null; registration: string | null };

const sol = (l: string) => `${fromBaseUnits(l, 9)} SOL`;

export function ReceiptList() {
  const t = useTranslations("receipts");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ items: Receipt[] }>("/api/fees/receipts");
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-48" />;
  if (!data.items.length) return <EmptyState icon={<ReceiptText className="size-5" />} title={t("empty")} description={t("emptyDesc")} />;
  return (
    <Card>
      <ul className="divide-y divide-border">
        {data.items.map((r) => (
          <li key={r.id}>
            <Link href={`/app/receipts/${r.id}`} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-surface-2/50" data-testid="receipt-row">
              <ReceiptText className="size-5 text-fg-muted" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium"><bdi>{receiptNo(r)}</bdi> <span className="ms-1 text-sm font-normal text-fg-muted">{r.description}</span></span>
                <span className="text-xs text-fg-subtle">{new Date(r.paidAt).toLocaleString(locale)}</span>
              </span>
              {r.network === "devnet" && <Badge tone="warning">{t("testNetwork")}</Badge>}
              <span className="tabular" dir="ltr">{sol(r.lamports)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ReceiptView({ id }: { id: string }) {
  const t = useTranslations("receipts");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ receipt: Receipt & Pick<Payment, "refunds">; issuer: Issuer }>(`/api/fees/receipts/${id}`);
  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  const { receipt: r, issuer } = data;
  const usd = (v: string) => Number(v).toLocaleString(locale, { style: "currency", currency: "USD", maximumFractionDigits: Number(v) < 1 ? 4 : 2 });
  const rows: [string, React.ReactNode][] = [
    [t("number"), <span key="n" className="font-mono" dir="ltr">{receiptNo(r)}</span>],
    [t("date"), `${new Date(r.paidAt).toLocaleString(locale, { timeZone: "UTC" })} UTC`],
    [t("service"), r.description],
    [t("amount"), <span key="a" className="font-semibold tabular" dir="ltr">{sol(r.lamports)}</span>],
    ...(r.usdValue && r.solUsd ? [[t("value"), t("valueAt", { usd: usd(r.usdValue), price: usd(r.solUsd) })] as [string, React.ReactNode]] : []),
    [t("network"), r.network === "mainnet" ? "Solana Mainnet" : `Solana Devnet · ${t("testNetwork")}`],
    [t("payer"), <span key="p" className="break-all font-mono text-xs" dir="ltr">{r.payerWallet}</span>],
    [t("recipient"), <span key="r" className="break-all font-mono text-xs" dir="ltr">{r.treasury}</span>],
    [t("tx"), <a key="t" href={explorerUrl("tx", r.signature, r.network)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all font-mono text-xs text-accent print:text-fg" dir="ltr">{r.signature} <ExternalLink className="size-3 shrink-0 print:hidden" /></a>],
    ...(r.refunds.length ? [[t("paidBack"), <RefundLines key="b" refunds={r.refunds} network={r.network} />] as [string, React.ReactNode]] : []),
    ...(r.termsVersion ? [[t("terms"), <Link key="v" href="/legal/terms#fees" className="text-accent print:text-fg">{t("termsVersion", { version: r.termsVersion })}</Link>] as [string, React.ReactNode]] : []),
  ];
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Button variant="ghost" size="sm" asChild><Link href="/app/receipts"><ArrowLeft className="rtl:rotate-180" /> {t("all")}</Link></Button>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" asChild><Link href={`/app/support?receipt=${r.id}`} data-testid="receipt-ask"><LifeBuoy /> {t("ask")}</Link></Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()} data-testid="print-receipt"><Printer /> {t("print")}</Button>
        </div>
      </div>
      <Card className="print:border-0 print:shadow-none">
        <CardContent className="pt-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
            <div>
              <Logo />
              {issuer.name ? (
                <div className="mt-3 text-xs leading-relaxed text-fg-muted">
                  <p className="font-medium text-fg">{issuer.name}</p>
                  {issuer.address && <p className="whitespace-pre-line">{issuer.address}</p>}
                  {issuer.registration && <p>{issuer.registration}</p>}
                </div>
              ) : null}
            </div>
            <div className="text-end">
              <h1 className="font-display text-2xl font-semibold">{t("receipt")}</h1>
              <p className="mt-1 text-xs text-fg-subtle">{t("subtitle")}</p>
            </div>
          </div>
          <dl className="divide-y divide-border">
            {rows.map(([k, v]) => <div key={k} className="grid gap-1 py-3 sm:grid-cols-[160px_1fr]"><dt className="text-sm text-fg-muted">{k}</dt><dd className="text-sm">{v}</dd></div>)}
          </dl>
          <div className="mt-5 grid gap-2 rounded-xl bg-surface-2 p-4 text-xs leading-relaxed text-fg-muted">
            <p className="flex items-start gap-2"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-positive" /> {t("verified")}</p>
            <p>{t("nature")}</p>
            <p>{t("refund")}</p>
            {!issuer.name && <p>{t("noIssuer")}</p>}
          </div>
          <p className="mt-4 text-[11px] text-fg-subtle">{t("issuedBy", { date: new Date().toLocaleDateString(locale) })} · {formatNumber(Number(r.lamports), "en")} lamports</p>
        </CardContent>
      </Card>
    </div>
  );
}
