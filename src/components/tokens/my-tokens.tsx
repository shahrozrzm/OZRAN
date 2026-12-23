"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Coins, ExternalLink, Lock, PlusCircle, Rocket, ScanSearch, Settings2, SlidersHorizontal } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { CopyButton, EmptyState, ErrorState, Skeleton, Stat } from "@/components/ui/misc";
import { TokenIcon } from "@/components/market/token-icon";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, shortAddress, timeAgo } from "@/lib/utils";
import { GlowCard } from "@/components/ui/live";

type Meta = { name: string; symbol: string; image: string | null };
type Tok = { id: string; mint: string; network: "devnet" | "mainnet"; program: "SPL_TOKEN" | "TOKEN_2022"; name: string; symbol: string; createdAt: string; metadata: Meta | null };
type Cre = { id: string; network: string; status: string; error: string | null; createdAt: string; mint: string | null; metadata: Meta };

const NEXT = [
  { k: "launch", href: "/app/launchpad/new", icon: Rocket },
  { k: "lock", href: "/app/launchpad/locks", icon: Lock },
  { k: "simulate", href: "/app/simulator", icon: SlidersHorizontal },
] as const;

export function MyTokens() {
  const t = useTranslations("tokens");
  const c = useTranslations("common");
  const locale = useLocale();
  const [q, setQ] = useState("");
  const { data, error, loading, refresh } = useApi<{ tokens: Tok[]; creations: Cre[] }>("/api/tokens");
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-64" />;
  if (!data) return null;
  const attempts = data.creations;
  const count = (n: Tok["network"]) => data.tokens.filter((x) => x.network === n).length;
  const needle = q.trim().toLowerCase();
  const shown = needle ? data.tokens.filter((x) => `${x.name} ${x.symbol} ${x.mint}`.toLowerCase().includes(needle)) : data.tokens;
  return (
    <div className="space-y-8">
      {!data.tokens.length ? (
        <EmptyState icon={<Coins className="size-5" />} title={t("empty")} description={t("emptyDesc")} action={<Button asChild variant="metal"><Link href="/app/create"><PlusCircle /> {t("createFirst")}</Link></Button>} />
      ) : (
        <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="token-stats">
          {([["total", data.tokens.length], ["devnet", count("devnet")], ["mainnet", count("mainnet")], ["unfinished", attempts.filter((a) => a.status !== "EXPIRED").length]] as const).map(([k, v]) => <Card key={k} className="p-4"><Stat label={t(`stats.${k}`)} value={formatNumber(v, locale)} /></Card>)}
        </div>
        {data.tokens.length > 6 && <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("find")} aria-label={t("find")} className="max-w-sm" />}
        {!shown.length && <p className="text-sm text-fg-muted">{t("noneMatch")}</p>}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((tk) => (
            <GlowCard key={tk.id}>
              <Card className="flex h-full flex-col p-5" data-testid="my-token">
                <Link href={`/app/tokens/${tk.id}`} className="group flex items-center gap-3">
                  <TokenIcon src={tk.metadata?.image} symbol={tk.symbol} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display font-semibold group-hover:text-accent">{tk.name}</span>
                    <span className="block text-xs text-fg-muted">{tk.symbol}</span>
                  </span>
                  <Badge tone={tk.network === "mainnet" ? "warning" : "neutral"}>{tk.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
                </Link>
                <dl className="mt-4 grid gap-1.5 border-t border-border pt-4 text-xs">
                  <div className="flex items-center justify-between gap-2"><dt className="text-fg-subtle">{c("address")}</dt><dd className="flex items-center gap-1 font-mono" dir="ltr">{shortAddress(tk.mint, 4, 4)}<CopyButton value={tk.mint} /><a href={explorerUrl("address", tk.mint, tk.network)} target="_blank" rel="noopener noreferrer" aria-label={c("openExplorer")} className="hit rounded-md p-[5px] text-fg-subtle hover:text-fg"><ExternalLink className="size-3.5" /></a></dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-fg-subtle">{t("standard")}</dt><dd>{tk.program === "TOKEN_2022" ? "Token-2022" : "SPL Token"}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-fg-subtle">{t("created")}</dt><dd>{timeAgo(tk.createdAt, locale)}</dd></div>
                </dl>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button size="sm" variant="secondary" asChild><Link href={`/app/tokens/${tk.id}`}><Settings2 /> {t("manage")}</Link></Button>
                  <Button size="sm" variant="ghost" asChild><Link href={`/app/scanner/token?address=${tk.mint}&network=${tk.network}`}><ScanSearch /> {t("scan")}</Link></Button>
                </div>
              </Card>
            </GlowCard>
          ))}
        </div>
        <section aria-labelledby="token-next">
          <h2 id="token-next" className="mb-3 font-display text-lg font-semibold">{t("next.title")}</h2>
          <ul className="grid gap-3 sm:grid-cols-3">
            {NEXT.map((x) => <li key={x.k}><Link href={x.href} className="card flex h-full gap-3 p-4 transition-colors hover:border-border-strong"><x.icon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden /><span><span className="block text-sm font-medium">{t(`next.${x.k}.title`)}</span><span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{t(`next.${x.k}.body`)}</span></span></Link></li>)}
          </ul>
        </section>
        </>
      )}
      {!!attempts.length && (
        <section>
          <h2 className="mb-3 font-display text-lg font-semibold">{t("attempts")}</h2>
          <Card className="divide-y divide-border">
            {attempts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium">{a.metadata.name} <span className="text-fg-muted">{a.metadata.symbol}</span></p>{a.error && <p className="text-xs text-negative">{a.error}</p>}</div>
                <Badge tone={a.status === "FAILED" ? "negative" : a.status === "SUBMITTED" ? "signal" : "neutral"}>{t(`status.${a.status}`)}</Badge>
                <span className="text-xs text-fg-subtle">{timeAgo(a.createdAt, locale)}</span>
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
