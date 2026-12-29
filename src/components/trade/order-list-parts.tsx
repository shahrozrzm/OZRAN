"use client";
import { useLocale, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber, shortAddress } from "@/lib/utils";

export type OrderTokens = Record<string, { symbol: string; verified: boolean }>;

/** A token in an order row: its symbol, with the address next to it unless the token is verified (any token can be called "USDC"). */
export function orderToken(mint: string, tokens?: OrderTokens): string {
  const k = tokens?.[mint];
  return !k ? shortAddress(mint, 3, 3) : k.verified ? k.symbol : `${k.symbol} (${shortAddress(mint, 3, 3)})`;
}

/** Jupiter gives its orders in pages of ten: without this the older ones could neither be seen nor cancelled (BUG-137). */
export function OrderPager({ page, pages, onPage, busy }: { page: number; pages: number; onPage: (p: number) => void; busy?: boolean }) {
  const tc = useTranslations("common");
  const locale = useLocale();
  if (page <= 1 && pages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-3 border-t border-border px-5 py-3 text-sm text-fg-muted" data-testid="order-pager">
      <Button size="sm" variant="secondary" disabled={page <= 1 || busy} onClick={() => onPage(page - 1)} aria-label={tc("previous")}><ChevronLeft className="rtl:rotate-180" /></Button>
      <span className="tabular">{formatNumber(page, locale)} / {formatNumber(Math.max(page, pages), locale)}</span>
      <Button size="sm" variant="secondary" disabled={page >= pages || busy} onClick={() => onPage(page + 1)} aria-label={tc("next")}><ChevronRight className="rtl:rotate-180" /></Button>
    </div>
  );
}
