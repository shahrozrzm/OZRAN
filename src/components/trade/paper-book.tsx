"use client";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection } from "@solana/wallet-adapter-react";
import { FlaskConical, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { previewCopy } from "@/lib/client/copy-exec";
import { paperSummary, type PaperBook } from "@/lib/copy-trade/paper";
import { cn, fromBaseUnits, shortAddress } from "@/lib/utils";

/** The simulated portfolio: each position valued by a live quote for selling all of it now. */
export function PaperBookView({ book, network, onReset }: { book: PaperBook; network: "devnet" | "mainnet"; onReset: () => void }) {
  const t = useTranslations("copyTrade.bot.paperBook");
  const locale = useLocale();
  const { connection } = useConnection();
  const [values, setValues] = useState<Map<string, bigint | null>>(new Map());
  const [loading, setLoading] = useState(false);

  const mintsKey = book.positions.map((p) => `${p.mint}:${p.tokens}`).join(",");
  const revalue = useCallback(async () => {
    setLoading(true);
    const next = new Map<string, bigint | null>();
    await Promise.all(book.positions.map(async (p) => {
      try {
        const q = await previewCopy(connection, { network, side: "sell", mint: p.mint, amountIn: p.tokens, slippageBps: 100 });
        next.set(p.mint, q.out);
      } catch {
        next.set(p.mint, null);
      }
    }));
    setValues(next);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revalue when positions change, not on every render
  }, [connection, network, mintsKey]);

  useEffect(() => {
    if (!book.positions.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- value positions from live quotes
    void revalue();
  }, [revalue, book.positions.length]);

  const sum = paperSummary(book, values);
  const sol = (l: bigint) => Number(fromBaseUnits(l, 9)).toLocaleString(locale, { maximumFractionDigits: 4 });
  const signed = (l: bigint | null) => (l == null ? "—" : `${l > 0n ? "+" : ""}${sol(l)} SOL`);
  const tone = (l: bigint | null) => (l == null || l === 0n ? "" : l > 0n ? "text-positive" : "text-negative");
  const total = sum.unrealizedLamports == null ? null : sum.unrealizedLamports + sum.realizedLamports;

  return (
    <div className="mt-4 rounded-2xl border border-border bg-surface-2/30 p-4" data-testid="paper-book">
      <div className="mb-3 flex items-center gap-2">
        <FlaskConical className="size-4 text-accent" />
        <p className="flex-1 text-sm font-medium">{t("title")}</p>
        {!!book.positions.length && <Button size="icon" variant="ghost" aria-label={t("refresh")} onClick={() => void revalue()} disabled={loading}><RefreshCw className={cn(loading && "animate-spin")} /></Button>}
        {(!!book.fills.length || !!book.positions.length) && <Button size="sm" variant="ghost" onClick={onReset}><RotateCcw /> {t("reset")}</Button>}
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 [&>*]:min-w-0">
        {[
          { k: "spent", v: `${sol(book.spentLamports)} SOL` },
          { k: "open", v: sum.openValueLamports == null ? "—" : `${sol(sum.openValueLamports)} SOL` },
          { k: "realized", v: signed(sum.realizedLamports), tone: tone(sum.realizedLamports) },
          { k: "total", v: signed(total), tone: tone(total) },
        ].map((c) => (
          <div key={c.k} className="rounded-xl border border-border bg-surface p-3">
            <dt className="text-[11px] text-fg-subtle">{t(c.k)}</dt>
            <dd className={cn("mt-1 truncate text-sm font-semibold tabular", c.tone)}><bdi dir="ltr">{c.v}</bdi></dd>
          </div>
        ))}
      </dl>
      {book.positions.length ? (
        <ul className="mt-3 divide-y divide-border text-sm">
          {book.positions.map((p) => {
            const v = values.get(p.mint);
            const pnl = v == null ? null : v - p.costLamports;
            return (
              <li key={p.mint} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-xs" dir="ltr">{shortAddress(p.mint, 4, 4)}</span>
                <span className="text-xs text-fg-muted tabular">{t("cost", { sol: sol(p.costLamports) })}</span>
                <span className={cn("w-28 text-end text-xs font-medium tabular", tone(pnl))}><bdi dir="ltr">{v === undefined ? "…" : signed(pnl)}</bdi></span>
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-3 text-xs text-fg-muted">{t("empty")}</p>}
      <p className="mt-3 text-[11px] leading-relaxed text-fg-subtle">{t("note")}</p>
    </div>
  );
}
