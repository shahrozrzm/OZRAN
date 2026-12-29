"use client";
import { Download } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/utils";

export type AdminTabProps = { permissions: string[] };
export const lamportsToSol = (l: string | number | bigint) => Number(BigInt(l)) / 1e9;

/** An amount or a name inside a sentence of a right-to-left language keeps its own order. */
export const iso = (s: string) => `\u2068${s}\u2069`;

/** Amounts as the finance pages write them. */
export function useMoney() {
  const locale = useLocale();
  return {
    sol: (lamports: string) => `${formatNumber(lamportsToSol(lamports), locale, { maxFrac: 9 })} SOL`,
    usd: (v: string) => Number(v).toLocaleString(locale, { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(Number(v)) < 1 ? 4 : 2 }),
  };
}

export function CsvButton({ href }: { href: string }) {
  const t = useTranslations("admin");
  return <Button asChild variant="secondary" size="sm"><a href={href} download><Download /> {t("exportCsv")}</a></Button>;
}

const pagesOf = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / pageSize));

/** Dealing with the last entry of the last page leaves that page empty: go to the page before, not to "nothing here" (BUG-115). */
export function usePageInRange(page: number, data: { total: number; pageSize?: number } | null, setPage: (p: number) => void) {
  const last = data ? pagesOf(data.total, data.pageSize ?? 25) : page;
  if (page > last) setPage(last);
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const t = useTranslations("admin");
  const pages = pagesOf(total, pageSize);
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-3 px-5 py-3 text-sm">
      <span className="tabular text-fg-muted">{t("pageOf", { page, pages })}</span>
      <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t("prev")}</Button>
      <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>{t("next")}</Button>
    </div>
  );
}

export const th = "px-4 py-2.5 text-start text-xs font-medium text-fg-subtle";
export const td = "px-4 py-2.5";
