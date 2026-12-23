"use client";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDownLeft, ArrowUpRight, WalletCards } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Address, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import type { OfficialWallet } from "@/lib/treasury";
import { fromBaseUnits } from "@/lib/utils";

/** OZRAN's own wallets, one per purpose, with what came in and went out. Wallets that do not exist yet say so. */
export function OfficialWallets() {
  const t = useTranslations("transparency.wallets");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ wallets: OfficialWallet[] }>("/api/platform/treasury");
  const sol = (l: string, sign = false) => `${new Intl.NumberFormat(locale, { maximumFractionDigits: 6, signDisplay: sign ? "always" : "auto" }).format(Number(fromBaseUnits(BigInt(l), 9)))} SOL`;
  return (
    <section data-testid="official-wallets">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><WalletCards className="size-5 text-accent" aria-hidden />{t("title")}</h2>
      <p className="mt-1 max-w-3xl text-sm text-fg-muted">{t("intro")}</p>
      {error && !data ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? <Skeleton className="mt-4 h-48" /> : (
        <ul className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.wallets.map((w) => (
            <li key={w.purpose} className="card p-5" data-testid={`wallet-${w.purpose}`}>
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">{t(`purpose.${w.purpose}`)}</h3><Badge tone={w.address ? "positive" : "neutral"}>{w.address ? "Mainnet" : t("notCreated")}</Badge></div>
              <p className="mt-1 text-sm text-fg-muted">{t(`about.${w.purpose}`)}</p>
              {w.address && (
                <div className="mt-4 grid gap-3 text-sm">
                  <Address value={w.address} head={6} tail={6} href={explorerUrl("address", w.address, w.network)} />
                  <p className="flex justify-between gap-3"><span className="text-fg-muted">{t("balance")}</span><bdi dir="ltr" className="font-medium tabular">{w.lamports === null ? t("unreadable") : sol(w.lamports)}</bdi></p>
                  {w.movements === null ? <p className="text-fg-muted">{t("historyUnreadable")}</p> : !w.movements.length ? <p className="text-fg-muted">{t("noMovements")}</p> : (
                    <ul className="divide-y divide-border border-t border-border">
                      {w.movements.map((m) => {
                        const incoming = !m.lamports.startsWith("-");
                        return (
                          <li key={m.signature}><a href={explorerUrl("tx", m.signature, w.network)} target="_blank" rel="noopener noreferrer" className="flex min-h-10 items-center gap-2 py-2 hover:text-accent">
                            {incoming ? <ArrowDownLeft className="size-4 text-positive" aria-hidden /> : <ArrowUpRight className="size-4 text-warning" aria-hidden />}<span>{incoming ? t("in") : t("out")}</span>
                            {m.at && <time dateTime={m.at} className="text-xs text-fg-subtle">{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(m.at))}</time>}<bdi dir="ltr" className="ms-auto tabular">{sol(m.lamports, true)}</bdi>
                          </a></li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
