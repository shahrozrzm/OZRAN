"use client";
import { useLocale, useTranslations } from "next-intl";
import { Coins, PlusCircle } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { TokenIcon } from "@/components/market/token-icon";
import { useApi } from "@/lib/client/use-fetch";
import { shortAddress, timeAgo } from "@/lib/utils";
import { GlowCard } from "@/components/ui/live";

type Meta = { name: string; symbol: string; image: string | null };
type Tok = { id: string; mint: string; network: "devnet" | "mainnet"; program: "SPL_TOKEN" | "TOKEN_2022"; name: string; symbol: string; createdAt: string; metadata: Meta | null };
type Cre = { id: string; network: string; status: string; error: string | null; createdAt: string; mint: string | null; metadata: Meta };

export function MyTokens() {
  const t = useTranslations("tokens");
  const locale = useLocale();
  const { data, error, loading, refresh } = useApi<{ tokens: Tok[]; creations: Cre[] }>("/api/tokens");
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-64" />;
  if (!data) return null;
  const attempts = data.creations;
  return (
    <div className="space-y-8">
      {!data.tokens.length ? (
        <EmptyState icon={<Coins className="size-5" />} title={t("empty")} description={t("emptyDesc")} action={<Button asChild variant="metal"><Link href="/app/create"><PlusCircle /> {t("createFirst")}</Link></Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.tokens.map((tk) => (
            <Link key={tk.id} href={`/app/tokens/${tk.id}`} className="group">
              <GlowCard>
              <Card className="h-full p-5 transition-colors group-hover:border-border-strong">
                <div className="flex items-center gap-3">
                  <TokenIcon src={tk.metadata?.image} symbol={tk.symbol} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display font-semibold">{tk.name}</p>
                    <p className="font-mono text-xs text-fg-muted">{tk.symbol} · {shortAddress(tk.mint, 4, 4)}</p>
                  </div>
                  <Badge tone={tk.network === "mainnet" ? "warning" : "neutral"}>{tk.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
                </div>
                <div className="mt-4 flex justify-between text-xs text-fg-subtle"><span>{tk.program === "TOKEN_2022" ? "Token-2022" : "SPL Token"}</span><span>{timeAgo(tk.createdAt, locale)}</span></div>
              </Card>
              </GlowCard>
            </Link>
          ))}
        </div>
      )}
      {!!attempts.length && (
        <section>
          <h2 className="mb-3 font-display text-lg font-semibold">{t("attempts")}</h2>
          <Card className="divide-y divide-border">
            {attempts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium">{c.metadata.name} <span className="text-fg-muted">{c.metadata.symbol}</span></p>{c.error && <p className="text-xs text-negative">{c.error}</p>}</div>
                <Badge tone={c.status === "FAILED" ? "negative" : c.status === "SUBMITTED" ? "signal" : "neutral"}>{t(`status.${c.status}`)}</Badge>
                <span className="text-xs text-fg-subtle">{timeAgo(c.createdAt, locale)}</span>
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
