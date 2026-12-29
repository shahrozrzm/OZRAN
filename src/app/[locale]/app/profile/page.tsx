"use client";
import { useLocale, useTranslations } from "next-intl";
import { BadgeCheck, Pencil, Coins, Rocket, ArrowLeftRight, History, Wallet } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Address, EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useAuth } from "@/components/providers/auth-provider";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { shortAddress, timeAgo } from "@/lib/utils";

type Activity = {
  tokens: { id: string; mint: string; symbol: string; name: string; network: "devnet" | "mainnet"; createdAt: string }[];
  projects: { id: string; slug: string; name: string; status: string; createdAt: string }[];
  trades: { id: string; signature: string; network: "devnet" | "mainnet"; inputMint: string; outputMint: string; inAmount: string; outAmount: string; createdAt: string }[];
  activity: { id: string; action: string; createdAt: string }[];
};

function Profile() {
  const t = useTranslations("profile");
  const tn = useTranslations("nav");
  const tc = useTranslations("common");
  const ts = useTranslations("launchpad.status");
  const actionName = (a: string) => { const k = `actions.${a.replace(/\./g, "_")}` as "actions.auth_login"; return t.has(k) ? t(k) : a; };
  const locale = useLocale();
  const { user } = useAuth();
  const { data, error, loading, refresh } = useApi<Activity>("/api/me/activity");
  if (!user) return null;
  const name = user.displayName ?? user.username ?? (user.wallets[0] ? shortAddress(user.wallets[0].address) : user.email ?? "—");

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="h-28 bg-[linear-gradient(120deg,var(--surface-2),var(--surface-3))] grid-bg" />
        <CardContent className="-mt-12 flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex size-24 items-center justify-center overflow-hidden rounded-3xl border-4 border-surface bg-surface-3">
            {user.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.avatarUrl} alt="" className="size-full object-cover" />
            ) : <span className="font-display text-2xl font-semibold text-fg-muted">{name.slice(0, 2).toUpperCase()}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 font-display text-2xl font-semibold">{name}{user.verified && <BadgeCheck className="size-5 text-signal" />}</h2>
            <p className="text-sm text-fg-muted">{user.username ? `@${user.username} · ` : ""}{t("memberSince", { date: new Date(user.createdAt).toLocaleDateString(locale, { year: "numeric", month: "long" }) })}</p>
            {user.bio && <p className="mt-2 max-w-xl text-sm">{user.bio}</p>}
          </div>
          <div className="flex gap-2">
            <Badge tone={user.verified ? "positive" : "neutral"}>{user.verified ? t("verified") : t("unverified")}</Badge>
            <Button size="sm" variant="secondary" asChild><Link href="/app/settings?tab=account"><Pencil /> {t("editProfile")}</Link></Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Wallet className="size-4" />{t("wallets")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {user.wallets.length === 0 && <p className="text-sm text-fg-muted">—</p>}
            {user.wallets.map((w) => (
              <div key={w.id} className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5">
                <span className="min-w-0"><span className="block text-sm">{w.label ?? t("wallet")}</span><Address value={w.address} href={explorerUrl("address", w.address, "mainnet")} /></span>
                {w.isDefault && <Badge tone="accent">{t("default")}</Badge>}
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Coins className="size-4" />{t("createdTokens")}</CardTitle><Link href="/app/tokens" aria-label={tc("viewAll")} className="-m-2 p-2 text-xs text-fg-muted hover:text-fg"><span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link></CardHeader>
          <CardContent className="space-y-2">
            {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading ? <Skeleton className="h-16" /> : !data?.tokens.length ? <EmptyState className="py-6" title={t("noTokens")} action={<Button size="sm" asChild><Link href="/app/create">{tn("createToken")}</Link></Button>} /> :
              data.tokens.map((tk) => (
                <Link key={tk.id} href={`/app/tokens/${tk.mint}?network=${tk.network}`} className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 hover:bg-surface-2">
                  <span><span className="font-medium">{tk.symbol}</span> <span className="text-sm text-fg-muted">{tk.name}</span></span>
                  <Badge tone={tk.network === "mainnet" ? "warning" : "neutral"}>{tk.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
                </Link>
              ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Rocket className="size-4" />{t("projects")}</CardTitle><Link href="/app/launchpad/mine" aria-label={tc("viewAll")} className="-m-2 p-2 text-xs text-fg-muted hover:text-fg"><span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link></CardHeader>
          <CardContent className="space-y-2">
            {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading ? <Skeleton className="h-16" /> : !data?.projects.length ? <p className="text-sm text-fg-muted">{t("noProjects")}</p> :
              data.projects.map((p) => (
                <Link key={p.id} href={`/app/launchpad/${p.slug}`} className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 hover:bg-surface-2">
                  <span className="font-medium">{p.name}</span><Badge>{ts.has(p.status as "DRAFT") ? ts(p.status as "DRAFT") : p.status}</Badge>
                </Link>
              ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ArrowLeftRight className="size-4" />{t("tradingHistory")}</CardTitle><Link href="/app/trade/history" aria-label={tc("viewAll")} className="-m-2 p-2 text-xs text-fg-muted hover:text-fg"><span aria-hidden className="inline-block rtl:-scale-x-100">→</span></Link></CardHeader>
          <CardContent className="space-y-2">
            {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading ? <Skeleton className="h-16" /> : !data?.trades.length ? <p className="text-sm text-fg-muted">{t("noTrades")}</p> :
              data.trades.slice(0, 6).map((tr) => (
                <a key={tr.id} href={explorerUrl("tx", tr.signature, tr.network)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 font-mono text-xs hover:bg-surface-2" dir="ltr">
                  <span>{shortAddress(tr.inputMint)} → {shortAddress(tr.outputMint)}</span><span className="text-fg-subtle">{timeAgo(tr.createdAt, locale)}</span>
                </a>
              ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-4" />{t("activity")}</CardTitle></CardHeader>
        <CardContent>
          {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading ? <Skeleton className="h-24" /> : !data?.activity.length ? <p className="text-sm text-fg-muted">{t("noActivity")}</p> : (
            <ol className="space-y-2 border-s border-border ps-4">
              {data.activity.map((a) => (
                <li key={a.id} className="relative text-sm"><span className="absolute -start-[21px] top-1.5 size-2 rounded-full bg-surface-3" />
                  <span>{actionName(a.action)}</span> <span className="text-xs text-fg-subtle">· {timeAgo(a.createdAt, locale)}</span>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ProfilePage() {
  const t = useTranslations("profile");
  const n = useTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("settings")} title={t("title")} description={t("description")} />
      <RequireAuth message={t("signInToView")}><Profile /></RequireAuth>
    </>
  );
}
