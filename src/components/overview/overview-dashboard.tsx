"use client";
import { useEffect, useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { Coins, ScanSearch, Wallet, ArrowLeftRight, Landmark, Rocket, ArrowUpRight, Activity } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Notice, Skeleton, ChangePill, ErrorState, Stat } from "@/components/ui/misc";
import { AnimatedNumber, GlowCard } from "@/components/ui/live";
import { MarketPulse, MoversTicker } from "./market-pulse";
import { Announcements } from "@/components/community/announcements";
import { OZRN_MINT } from "@/lib/ozrn";
import { ROADMAP, roadmapCounts } from "@/lib/roadmap";
import { Badge } from "@/components/ui/badge";
import { MarketTable } from "@/components/market/market-table";
import { TokenIcon } from "@/components/market/token-icon";
import { WalletButton } from "@/components/shell/wallet-button";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { useFavorites } from "@/lib/client/use-favorites";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@/lib/solana/constants";
import { shortAddress, timeAgo } from "@/lib/utils";
import type { MarketToken, ProviderHealth } from "@/lib/market/types";

type ListRes = { items: MarketToken[]; degraded?: boolean };

function Majors() {
  const t = useTranslations("overview");
  const locale = useLocale();
  const usd = useUsd();
  const { data, error, loading, refresh } = useApi<ListRes>("/api/market/tokens?category=majors&pageSize=10", { refreshMs: 60_000 });
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  return (
    <div className="space-y-3">
      {data?.degraded && <Notice tone="warning">{t("majorsDegraded")}</Notice>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {loading && !data && Array.from({ length: 6 }).map((_, i) => <Card key={i} className="p-4"><Skeleton className="h-3 w-12" /><Skeleton className="mt-3 h-5 w-20" /></Card>)}
        {data?.items.map((tk, i) => (
          <motion.div key={tk.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
            <GlowCard><Link href={`/app/market/${tk.id}`} className="card block h-full p-4 transition-colors hover:border-border-strong">
              <div className="flex items-center gap-2"><TokenIcon src={tk.icon} symbol={tk.symbol} size={20} /><span className="text-sm font-medium">{tk.symbol}</span></div>
              <p className="mt-3 font-display text-lg font-semibold tabular" dir="ltr">{tk.priceUsd == null ? "—" : <AnimatedNumber value={tk.priceUsd} format={(v) => usd(v)} />}</p>
              <p className="text-xs"><ChangePill value={tk.change24h} locale={locale} /></p>
            </Link></GlowCard>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function WalletCard() {
  const t = useTranslations("overview");
  const locale = useLocale();
  const usd = useUsd();
  const { publicKey } = useWallet();
  const { connection } = useConnection();
  const { network } = useNetwork();
  const [state, setState] = useState<{ sol: number; accounts: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { data: prices } = useApi<{ prices: Record<string, { usdPrice: number }> }>(publicKey ? "/api/market/prices?ids=So11111111111111111111111111111111111111112" : null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears wallet data on disconnect; the fetch branch sets state asynchronously
    if (!publicKey) return setState(null);
    let off = false;
    (async () => {
      try {
        const [bal, a, b] = await Promise.all([
          connection.getBalance(publicKey),
          connection.getTokenAccountsByOwner(publicKey, { programId: new PublicKey(TOKEN_PROGRAM_ID) }),
          connection.getTokenAccountsByOwner(publicKey, { programId: new PublicKey(TOKEN_2022_PROGRAM_ID) }),
        ]);
        if (!off) { setState({ sol: bal / LAMPORTS_PER_SOL, accounts: a.value.length + b.value.length }); setErr(null); }
      } catch (e) { if (!off) setErr((e as Error).message); }
    })();
    return () => { off = true; };
  }, [publicKey, connection, network]);

  const solPrice = prices?.prices["So11111111111111111111111111111111111111112"]?.usdPrice;
  return (
    <Card className="h-full">
      <CardHeader><CardTitle>{t("yourWallet")}</CardTitle>{publicKey && <Badge tone={network === "mainnet" ? "positive" : "warning"}>{network}</Badge>}</CardHeader>
      <CardContent>
        {!publicKey ? (
          <div className="space-y-4"><p className="text-sm text-fg-muted">{t("connectPrompt")}</p><WalletButton /></div>
        ) : err ? (
          <p className="text-sm text-negative">{err}</p>
        ) : !state ? (
          <div className="space-y-3"><Skeleton className="h-6 w-32" /><Skeleton className="h-3 w-24" /></div>
        ) : (
          <div className="space-y-4">
            <p className="font-mono text-xs text-fg-muted" dir="ltr">{shortAddress(publicKey.toBase58(), 6, 6)}</p>
            <div className="grid grid-cols-2 gap-4">
              <Stat label={t("solBalance")} value={<span dir="ltr">{state.sol.toLocaleString(locale, { maximumFractionDigits: 4 })} SOL</span>}
                sub={network === "mainnet" && solPrice ? <span className="text-fg-muted" dir="ltr">≈ {usd(state.sol * solPrice)}</span> : null} />
              <Stat label={t("tokenAccounts")} value={state.accounts} />
            </div>
            <Button variant="secondary" size="sm" asChild><Link href="/app/portfolio">{t("viewPortfolio")} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Activity_() {
  const t = useTranslations("overview");
  const tc = useTranslations("common");
  const { user } = useAuth();
  const { data } = useApi<{ tokens: number; projects: number; vaults: number; trades: number }>(user ? "/api/me/summary" : null);
  return (
    <Card className="h-full">
      <CardHeader><CardTitle>{t("myActivity")}</CardTitle></CardHeader>
      <CardContent>
        {!user ? (
          <div className="space-y-4"><p className="text-sm text-fg-muted">{t("signInPrompt")}</p><Button size="sm" variant="secondary" asChild><Link href="/auth">{tc("signIn")}</Link></Button></div>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <Stat label={t("tokensCreated")} value={data?.tokens ?? "—"} />
            <Stat label={t("projects")} value={data?.projects ?? "—"} />
            <Stat label={t("vaults")} value={data?.vaults ?? "—"} />
            <Stat label={t("trades")} value={data?.trades ?? "—"} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function NewTokens() {
  const t = useTranslations("overview");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const usd = useUsd();
  const { data, loading, error } = useApi<ListRes>("/api/market/tokens?category=new&pageSize=6", { refreshMs: 60_000 });
  return (
    <Card>
      <CardHeader><CardTitle>{t("newTokens")}</CardTitle><Link href="/app/market?category=new" className="-my-2 py-2 text-xs text-fg-muted hover:text-fg">{tn("markets")} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link></CardHeader>
      <CardContent className="space-y-1 pt-3">
        {loading && !data && Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="my-2 h-8" />)}
        {error && <p className="text-sm text-fg-muted">{error.message}</p>}
        {data?.items.map((tk) => (
          <Link key={tk.id} href={`/app/market/${tk.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
            <TokenIcon src={tk.icon} symbol={tk.symbol} size={24} />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{tk.symbol}</span><span className="block truncate text-[11px] text-fg-subtle">{tk.createdAt ? timeAgo(tk.createdAt, locale) : tk.name}</span></span>
            <span className="text-sm tabular" dir="ltr">{usd(tk.liquidity, { compact: true })}</span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

function Providers() {
  const t = useTranslations("overview");
  const { data } = useApi<{ providers: ProviderHealth[] }>("/api/market/status", { refreshMs: 60_000 });
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4 text-fg-muted" />{t("providers")}</CardTitle></CardHeader>
      <CardContent className="space-y-2 pt-3">
        {data?.providers.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 text-sm" title={p.note ?? p.lastError ?? undefined}>
            <span className="capitalize text-fg-muted">{p.id.replace("-", " ")}</span>
            {!p.configured ? <Badge>{t("providerOff")}</Badge> : p.ok === null ? <Badge>{t("providerUnknown")}</Badge> : p.ok ? <Badge tone="positive">{t("providerOk")}</Badge> : <Badge tone="warning">{t("providerDegraded")}</Badge>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

const ROADMAP_COUNTS = roadmapCounts();

/** Where the project itself stands: roadmap progress and the state of the OZRAN token. Both from the code, nothing fetched. */
function ProjectCard() {
  const t = useTranslations("overview");
  const tn = useTranslations("nav");
  const tr = useTranslations("roadmap");
  const to = useTranslations("ozrn");
  const done = ROADMAP_COUNTS.completed;
  return (
    <Card data-testid="project-card">
      <CardHeader><CardTitle>{t("project")}</CardTitle><Link href="/community" className="-my-2 py-2 text-xs text-fg-muted hover:text-fg">{tn("community")} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link></CardHeader>
      <CardContent className="space-y-4 pt-3 text-sm">
        <Link href="/roadmap" className="group block">
          <span className="flex justify-between gap-3"><span className="group-hover:text-accent">{tr("title")}</span><span className="text-fg-muted">{t("roadmapDone", { done, total: ROADMAP.length })}</span></span>
          <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-3"><span className="progress-grow block h-full origin-left rounded-full bg-metal rtl:origin-right" style={{ width: `${(done / ROADMAP.length) * 100}%` }} /></span>
        </Link>
        <Link href="/ozran" className="group flex justify-between gap-3"><span className="group-hover:text-accent">{tn("ozrn")}</span><Badge tone={OZRN_MINT ? "positive" : "warning"}>{OZRN_MINT ? to("statusLive") : to("statusPre")}</Badge></Link>
      </CardContent>
    </Card>
  );
}

export function OverviewDashboard() {
  const t = useTranslations("overview");
  const tn = useTranslations("nav");
  const { user } = useAuth();
  const trending = useApi<ListRes>("/api/market/tokens?category=trending&interval=1h&pageSize=8", { refreshMs: 60_000 });
  const { favorites, toggle } = useFavorites();
  const name = user?.displayName ? `, ${user.displayName}` : "";

  const actions = [
    { k: "createToken", href: "/app/create", icon: Coins },
    { k: "scanToken", href: "/app/scanner/token", icon: ScanSearch },
    { k: "scanWallet", href: "/app/scanner/wallet", icon: Wallet },
    { k: "swap", href: "/app/trade", icon: ArrowLeftRight },
    { k: "newVault", href: "/app/vaults/new", icon: Landmark },
    { k: "submitProject", href: "/app/launchpad/new", icon: Rocket },
  ];

  return (
    <div className="space-y-8">
      <PageHeader eyebrow={tn("overview")} title={user ? t("welcome", { name }) : t("guest")} description={t("subtitle")} />

      <MarketPulse />
      <Announcements limit={2} hideEmpty />
      <MoversTicker />

      <section aria-label={t("quickActions")} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {actions.map((a) => (
          <Link key={a.k} href={a.href} className="card group flex flex-col items-center gap-2 px-2 py-4 text-center transition-colors hover:border-border-strong">
            <a.icon className="size-5 text-accent transition-transform group-hover:-translate-y-0.5" />
            <span className="text-xs text-fg-muted group-hover:text-fg">{t(a.k)}</span>
          </Link>
        ))}
      </section>

      <section><h2 className="mb-3 font-display text-sm font-semibold text-fg-muted">{t("majors")}</h2><Majors /></section>

      <div className="grid gap-4 lg:grid-cols-2"><WalletCard /><Activity_ /></div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card className="overflow-hidden">
          <CardHeader><CardTitle>{t("trending")}</CardTitle><Link href="/app/market?category=trending" className="-my-2 py-2 text-xs text-fg-muted hover:text-fg">{tn("markets")} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link></CardHeader>
          <div className="mt-3">
            {trending.error ? <ErrorState className="m-5" message={trending.error.message} onRetry={trending.refresh} /> :
              <MarketTable items={trending.data?.items ?? null} loading={trending.loading} compact rows={8} favorites={favorites} onToggleFavorite={toggle} />}
          </div>
        </Card>
        <div className="space-y-4"><ProjectCard /><NewTokens /><Providers /></div>
      </div>
    </div>
  );
}
