"use client";
import { useEffect, useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { notRateLimited, readWithRetry } from "@/lib/client/read-retry";
import { Coins, ScanSearch, Wallet, ArrowLeftRight, Landmark, Rocket, ArrowUpRight, Activity, Check } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Notice, Skeleton, ChangePill, ErrorState, Stat } from "@/components/ui/misc";
import { AnimatedNumber, GlowCard } from "@/components/ui/live";
import { MarketPulse, MoversTicker } from "./market-pulse";
import { Announcements } from "@/components/community/announcements";
import { OZRN_MINT } from "@/lib/ozrn";
import { TelegramIcon } from "@/components/brand/social-links";
import { OFFICIAL_LINKS } from "@/lib/site-content";
import { useRoadmap } from "@/components/roadmap/use-roadmap";
import { doneCount } from "@/lib/roadmap";
import { Badge } from "@/components/ui/badge";
import { MarketTable } from "@/components/market/market-table";
import { TokenIcon } from "@/components/market/token-icon";
import { isServiceOpen } from "@/lib/mainnet-services";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { useFavorites } from "@/lib/client/use-favorites";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@/lib/solana/constants";
import { useTxKind } from "@/components/transactions/tx-kind";
import { NotificationText, type NotificationRow } from "@/components/notifications/notification-text";
import { formatNumber, cn, shortAddress, timeAgo } from "@/lib/utils";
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
        {loading && !data && Array.from({ length: 10 }).map((_, i) => <Card key={i} className="h-[110px] p-4"><Skeleton className="h-3 w-12" /><Skeleton className="mt-3 h-5 w-20" /></Card>)}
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
  const te = useTranslations("errors.api");
  const { key: publicKey, canSign } = useMyWallet();
  const wallets = useAuth().user?.wallets.length ?? 0;
  const tw = useTranslations("wallet");
  const { connection } = useConnection();
  const { network } = useNetwork();
  const [state, setState] = useState<{ sol: number; accounts: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const { data: prices } = useApi<{ prices: Record<string, { usdPrice: number }> }>(publicKey ? "/api/market/prices?ids=So11111111111111111111111111111111111111112" : null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- another wallet or network: the former figures must not stay
    setState(null);
    setFailed(false);
    if (!publicKey) return;
    let off = false;
    void readWithRetry(() => Promise.all([
      connection.getBalance(publicKey),
      connection.getTokenAccountsByOwner(publicKey, { programId: new PublicKey(TOKEN_PROGRAM_ID) }),
      connection.getTokenAccountsByOwner(publicKey, { programId: new PublicKey(TOKEN_2022_PROGRAM_ID) }),
    ]), { stopped: () => off, retryable: notRateLimited }).then((r) => {
      if (off) return;
      if (!r.ok) return setFailed(true);
      const [bal, a, b] = r.value;
      setState({ sol: bal / LAMPORTS_PER_SOL, accounts: a.value.length + b.value.length });
    });
    return () => { off = true; };
  }, [publicKey, connection, network, tries]);

  const solPrice = prices?.prices["So11111111111111111111111111111111111111112"]?.usdPrice;
  return (
    <Card className="h-full" data-testid="wallet-card">
      <CardHeader><CardTitle>{publicKey && !canSign ? tw("accountWallet") : t("yourWallet")}</CardTitle>{publicKey && <Badge tone={network === "mainnet" ? "positive" : "warning"}>{network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>}</CardHeader>
      <CardContent>
        {!publicKey ? (
          <div className="space-y-4"><p className="text-sm text-fg-muted">{t("connectPrompt")}</p><WalletButton /></div>
        ) : failed ? (
          <ErrorState message={te("network")} onRetry={() => setTries((n) => n + 1)} />
        ) : !state ? (
          <div className="space-y-3"><Skeleton className="h-6 w-32" /><Skeleton className="h-3 w-24" /></div>
        ) : (
          <div className="space-y-4">
            <p className="font-mono text-xs text-fg-muted" dir="ltr" data-testid="wallet-card-address">{shortAddress(publicKey.toBase58(), 6, 6)}</p>
            <div className="grid grid-cols-2 gap-4">
              <Stat label={t("solBalance")} value={<span dir="ltr">{state.sol.toLocaleString(locale, { maximumFractionDigits: 4 })} SOL</span>}
                sub={network === "mainnet" && solPrice ? <span className="text-fg-muted" dir="ltr">≈ {usd(state.sol * solPrice)}</span> : null} />
              <Stat label={t("tokenAccounts")} value={formatNumber(state.accounts, locale)} />
            </div>
            {wallets > 1 && <p className="text-xs text-fg-subtle" data-testid="wallet-card-others">{t("oneOfWallets", { n: formatNumber(wallets, locale) })}</p>}
            <Button variant="secondary" size="sm" asChild><Link href="/app/portfolio">{t("viewPortfolio")} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type Summary = { tokens: number; projects: number; vaults: number; trades: number };

/** What is left to do before the platform is useful to this person. Gone once every step is done. */
function GettingStarted({ summary }: { summary: Summary | null }) {
  const t = useTranslations("overview.start");
  const format = useFormatter();
  const { user, loading } = useAuth();
  const { publicKey } = useWallet();
  const { network, setNetwork } = useNetwork();
  // On Mainnet with token creation open the step says "real token". Otherwise it says "a test token", and must not open
  // the form for real money.
  const real = network === "mainnet" && isServiceOpen("token-creation");
  const steps = [
    { k: "wallet", done: !!publicKey || !!user?.wallets.length, action: <WalletButton /> },
    { k: "signIn", done: !!user, action: <Button size="sm" variant="secondary" asChild><Link href="/auth">{t("signIn.action")}</Link></Button> },
    { k: "token", done: !!summary?.tokens, action: <Button size="sm" variant="secondary" asChild><Link href="/app/create" onClick={() => { if (!real) setNetwork("devnet"); }}>{t("token.action")}</Link></Button> },
  ] as const;
  // The counts are still loading: do not flash a step that may be done.
  if (!loading && (steps.every((s) => s.done) || (user && !summary))) return null;
  const next = steps.findIndex((s) => !s.done);
  return (
    // Until it is known who is here, the card is drawn as a guest gets it, so that the page does not jump when it appears.
    // For somebody who was signed in on this device it stays hidden until then (`data-signed`, src/lib/prefs-boot.ts).
    <Card data-testid="getting-started" className={cn(loading && "[[data-signed=yes]_&]:hidden")}>
      <CardHeader><CardTitle>{t("title")}</CardTitle><span className="text-xs text-fg-muted">{t("progress", { done: format.number(steps.filter((s) => s.done).length), total: format.number(steps.length) })}</span></CardHeader>
      <CardContent>
        <ol className="grid gap-3 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.k} data-done={s.done} className={cn("flex flex-col gap-3 rounded-2xl border p-4", i === next ? "border-accent/50 bg-accent/5" : "border-border")}>
              <div className="flex items-start gap-3">
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular", s.done ? "border-positive/40 bg-positive/10 text-positive" : "border-border text-fg-muted")}>{s.done ? <Check className="size-4" aria-label={t("done")} /> : format.number(i + 1)}</span>
                <div><p className="text-sm font-medium">{t(s.k === "token" && real ? "token.titleLive" : `${s.k}.title`)}</p><p className="mt-0.5 text-xs leading-relaxed text-fg-muted">{t(s.k === "token" && real ? "token.bodyLive" : `${s.k}.body`)}</p></div>
              </div>
              {i === next && <div className="mt-auto">{s.action}</div>}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function MyActivity({ data }: { data: Summary | null }) {
  const format = useFormatter();
  const t = useTranslations("overview");
  const rows = [["tokensCreated", "/app/tokens", data?.tokens], ["projects", "/app/launchpad/mine", data?.projects], ["vaults", "/app/vaults", data?.vaults], ["trades", "/app/trade/history", data?.trades]] as const;
  return (
    <Card className="h-full" data-testid="my-activity">
      <CardHeader><CardTitle>{t("myActivity")}</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-2 gap-2">
        {rows.map(([k, href, v]) => (
          <Link key={k} href={href} className="rounded-xl border border-border px-3 py-2.5 transition-colors hover:border-border-strong hover:bg-surface-2/60">
            <span className="block font-display text-xl font-semibold tabular">{v == null ? "—" : format.number(v)}</span><span className="block text-xs text-fg-muted">{t(k)}</span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

type Tx = { id: string; kind: string; status: "prepared" | "pending" | "confirmed" | "failed" | "expired"; at: string; summary: Record<string, string | null> };
const TX_TONE = { confirmed: "positive", pending: "warning", prepared: "neutral", failed: "negative", expired: "neutral" } as const;

/** The last few transactions OZRAN recorded, with the recorded status: pending is never shown as confirmed. */
function RecentTransactions() {
  const t = useTranslations("overview");
  const tx = useTranslations("txCenter");
  const kind = useTxKind();
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ items: Tx[] }>("/api/me/transactions");
  return (
    <Card className="h-full" data-testid="recent-transactions">
      <CardHeader><CardTitle>{t("recentTx")}</CardTitle><MoreLink href="/app/transactions">{t("viewAll")}</MoreLink></CardHeader>
      <CardContent>
        {error && !data ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
          : !data.items.length ? <p className="text-sm leading-relaxed text-fg-muted">{t("noTx")}</p>
          : <ul className="-my-2 divide-y divide-border">{data.items.slice(0, 4).map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0"><span className="block truncate font-medium">{kind(x.kind)}{x.summary.symbol && <span className="ms-1.5 text-fg-muted">{x.summary.symbol}</span>}</span><span className="block text-xs text-fg-subtle">{timeAgo(x.at, locale)}</span></span>
                <Badge tone={TX_TONE[x.status]}>{tx(`status.${x.status}`)}</Badge>
              </li>
            ))}</ul>}
      </CardContent>
    </Card>
  );
}

function LatestNotifications() {
  const t = useTranslations("notifications");
  const to = useTranslations("overview");
  const locale = useLocale();
  const { data } = useApi<{ items: NotificationRow[] }>("/api/notifications?limit=3");
  if (!data?.items.length) return null;
  return (
    <Card data-testid="latest-notifications">
      <CardHeader><CardTitle>{t("title")}</CardTitle><MoreLink href="/app/notifications">{to("viewAll")}</MoreLink></CardHeader>
      <CardContent className="space-y-1 pt-3">
        {data.items.map((n) => (
          <Link key={n.id} href={n.href ?? "/app/notifications"} className="-mx-2 block rounded-lg px-2 py-2 hover:bg-surface-2"><NotificationText n={n} /><span className="mt-1 block text-[11px] text-fg-subtle">{timeAgo(n.createdAt, locale)}</span></Link>
        ))}
      </CardContent>
    </Card>
  );
}

const MoreLink = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="-my-2 shrink-0 py-2 text-xs text-fg-muted hover:text-fg">{children} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link>;

function NewTokens() {
  const t = useTranslations("overview");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const usd = useUsd();
  const { data, loading, error } = useApi<ListRes>("/api/market/tokens?category=new&pageSize=6", { refreshMs: 60_000 });
  return (
    <Card>
      <CardHeader><CardTitle>{t("newTokens")}</CardTitle><MoreLink href="/app/market?category=new">{tn("markets")}</MoreLink></CardHeader>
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
          <div key={p.id} className="flex items-center justify-between gap-3 text-sm">
            <span className="capitalize text-fg-muted">{p.id.replace("-", " ")}</span>
            {!p.configured ? <Badge>{t("providerOff")}</Badge> : p.ok === null ? <Badge>{t("providerUnknown")}</Badge> : p.ok ? <Badge tone="positive">{t("providerOk")}</Badge> : <Badge tone="warning">{t("providerDegraded")}</Badge>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Where the project itself stands: roadmap progress and the state of the OZRAN token.  */
function ProjectCard() {
  const format = useFormatter();
  const t = useTranslations("overview");
  const tn = useTranslations("nav");
  const tr = useTranslations("roadmap");
  const to = useTranslations("ozrn");
  const { items } = useRoadmap();
  const done = doneCount(items);
  return (
    <Card data-testid="project-card">
      <CardHeader><CardTitle>{t("project")}</CardTitle><MoreLink href="/community">{tn("community")}</MoreLink></CardHeader>
      <CardContent className="space-y-4 pt-3 text-sm">
        <Link href="/roadmap" className="group block">
          <span className="flex justify-between gap-3"><span className="group-hover:text-accent">{tr("title")}</span><span className="text-fg-muted">{t("roadmapDone", { done: format.number(done), total: format.number(items.length) })}</span></span>
          <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-3"><span className="progress-grow block h-full origin-left rounded-full bg-metal rtl:origin-right" style={{ width: `${(done / items.length) * 100}%` }} /></span>
        </Link>
        <Link href="/ozran" className="group flex justify-between gap-3"><span className="group-hover:text-accent">{tn("ozrn")}</span><Badge tone="warning">{OZRN_MINT ? to("statusPublished") : to("statusPre")}</Badge></Link>
      </CardContent>
    </Card>
  );
}

/** The official channel. On a phone its only other place in the app is at the end of the menu drawer. */
function TelegramCard() {
  const t = useTranslations("official");
  const tl = useTranslations("landing");
  return (
    <a href={OFFICIAL_LINKS.telegram} target="_blank" rel="noopener noreferrer" data-testid="overview-telegram" className="card group flex items-center gap-4 p-4 transition-colors hover:border-border-strong">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-surface-2 text-accent"><TelegramIcon className="size-5" /></span>
      <span className="min-w-0 flex-1"><span className="block font-medium">{tl("joinTelegram")}</span><span className="block truncate text-xs text-fg-muted">{t("links.telegram")} · <bdi dir="ltr">@OZRANOfficial</bdi></span></span>
      <ArrowUpRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:-translate-y-0.5 group-hover:text-fg rtl:-scale-x-100" aria-hidden />
    </a>
  );
}

export function OverviewDashboard() {
  const t = useTranslations("overview");
  const tn = useTranslations("nav");
  const { user } = useAuth();
  const { publicKey } = useWallet();
  const summary = useApi<Summary>(user ? "/api/me/summary" : null);
  const trending = useApi<ListRes>("/api/market/tokens?category=trending&interval=1h&pageSize=8", { refreshMs: 60_000 });
  const { favorites, toggle } = useFavorites();
  const name = user?.displayName ? `, ${user.displayName}` : "";

  const actions = [
    { k: "createToken", href: "/app/create", icon: Coins },
    { k: "scanToken", href: "/app/scanner/token", icon: ScanSearch },
    { k: "scanWallet", href: "/app/scanner/wallet", icon: Wallet },
    { k: "swap", href: "/app/trade", icon: ArrowLeftRight },
    { k: "newVault", href: "/app/vaults?new=1", icon: Landmark },
    { k: "submitProject", href: "/app/launchpad/new", icon: Rocket },
  ];

  return (
    <div className="space-y-8">
      <PageHeader eyebrow={tn("overview")} title={user ? t("welcome", { name }) : t("guest")} description={t("subtitle")} />

      <GettingStarted summary={summary.data} />
      <Announcements limit={2} hideEmpty />
      {user ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><WalletCard /><MyActivity data={summary.data} /><div className="md:col-span-2 xl:col-span-1"><RecentTransactions /></div></div> : publicKey && <WalletCard />}

      <section aria-label={t("quickActions")} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {actions.map((a) => (
          <Link key={a.k} href={a.href} className="card group flex flex-col items-center gap-2 px-2 py-4 text-center transition-colors hover:border-border-strong">
            <a.icon className="size-5 text-accent transition-transform group-hover:-translate-y-0.5" />
            <span className="text-xs text-fg-muted group-hover:text-fg">{t(a.k)}</span>
          </Link>
        ))}
      </section>

      <TelegramCard />
      <MarketPulse />
      <MoversTicker />
      <section><h2 className="mb-3 font-display text-sm font-semibold text-fg-muted">{t("majors")}</h2><Majors /></section>

      <div className="grid gap-4 min-[1400px]:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="overflow-hidden">
          <CardHeader><CardTitle>{t("trending")}</CardTitle><MoreLink href="/app/market?category=trending">{tn("markets")}</MoreLink></CardHeader>
          <div className="mt-3">
            {trending.error ? <ErrorState className="m-5" message={trending.error.message} onRetry={trending.refresh} /> :
              <MarketTable items={trending.data?.items ?? null} loading={trending.loading} compact rows={8} favorites={favorites} onToggleFavorite={toggle} />}
          </div>
        </Card>
        <div className="space-y-4">{user && <LatestNotifications />}<ProjectCard /><NewTokens /><Providers /></div>
      </div>
    </div>
  );
}
