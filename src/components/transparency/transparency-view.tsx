"use client";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, Coins, FileCode2, Landmark, Receipt, Rocket } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CopyButton, EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { BarSeries } from "@/components/charts/simple-charts";
import { TokenIcon } from "@/components/market/token-icon";
import { OfficialWallets } from "./official-wallets";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl, METADATA_PROGRAM_ID, SQUADS_V4_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@/lib/solana/constants";
import { fromBaseUnits, shortAddress } from "@/lib/utils";

type Data = {
  counts: { tokensMainnet: number; tokensDevnet: number; users: number; projects: number; vaults: number };
  daily: { day: string; mainnet: number; devnet: number }[];
  fees: { treasury: string | null; totalLamports: string; totalCount: number; refundedLamports: string; last30Lamports: string; last30Count: number; receipts: { receipt: string; lamports: string; signature: string; paidAt: string; mint: string | null }[] };
  recent: { mint: string; network: "mainnet" | "devnet"; name: string; symbol: string; createdAt: string; signature: string; image: string | null }[];
  generatedAt: string;
};

/** Every program OZRAN builds transactions for, so anyone can check what they are signing against. */
const PROGRAMS = (launchpad: string) => [
  { name: "SPL Token", id: TOKEN_PROGRAM_ID, net: "mainnet" as const },
  { name: "Token-2022", id: TOKEN_2022_PROGRAM_ID, net: "mainnet" as const },
  { name: "Metaplex Token Metadata", id: METADATA_PROGRAM_ID, net: "mainnet" as const },
  { name: "Jupiter Aggregator v6", id: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", net: "mainnet" as const },
  { name: "Raydium CPMM", id: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", net: "mainnet" as const },
  { name: "Squads v4", id: SQUADS_V4_PROGRAM_ID, net: "mainnet" as const },
  { name: "OZRAN Launchpad", id: launchpad, net: "devnet" as const },
];

function Tile({ icon: Icon, label, value, hint }: { icon: typeof Coins; label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 text-xs text-fg-subtle"><Icon className="size-4 text-accent" />{label}</div>
      <p className="mt-3 font-display text-3xl font-semibold tracking-tight tabular"><bdi dir="ltr">{value}</bdi></p>
      {hint && <p className="mt-1 text-xs text-fg-muted">{hint}</p>}
    </div>
  );
}

function AddressCell({ value, net }: { value: string; net: "mainnet" | "devnet" }) {
  return (
    <span className="flex items-center gap-2">
      <a href={explorerUrl("address", value, net)} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-accent hover:underline" dir="ltr" title={value}>{shortAddress(value, 6, 6)}</a>
      <CopyButton value={value} />
    </span>
  );
}

export function TransparencyView({ launchpadProgram }: { launchpadProgram: string }) {
  const t = useTranslations("transparency");
  const locale = useLocale();
  const { data, error, loading, refresh } = useApi<Data>("/api/platform/transparency", { refreshMs: 60_000 });
  const num = (v: number) => new Intl.NumberFormat(locale).format(v);
  const sol = (l: string) => `${new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(Number(fromBaseUnits(BigInt(l), 9)))} SOL`;
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const day = (d: string) => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(`${d}T00:00:00Z`));

  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <div className="min-h-dvh space-y-4"><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div><Skeleton className="h-64" /></div>;
  if (!data) return null;

  return (
    <div className="space-y-10" data-testid="transparency">
      <section>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Tile icon={Coins} label={t("tokensMainnet")} value={num(data.counts.tokensMainnet)} hint={t("tokensDevnet", { n: num(data.counts.tokensDevnet) })} />
          <Tile icon={Receipt} label={t("feesTotal")} value={sol(data.fees.totalLamports)} hint={t("feesCount", { n: num(data.fees.totalCount) })} />
          <Tile icon={Rocket} label={t("projects")} value={num(data.counts.projects)} />
          <Tile icon={Landmark} label={t("vaults")} value={num(data.counts.vaults)} hint={t("users", { n: num(data.counts.users) })} />
        </div>
        <p className="mt-3 text-xs text-fg-subtle">{t("countsNote")}</p>
      </section>

      <section className="card p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">{t("dailyTitle")}</h2>
          <span className="text-xs text-fg-subtle">{t("dailyNote")}</span>
        </div>
        <div className="mt-5">
          <BarSeries data={data.daily.map((d) => ({ label: day(d.day), value: d.mainnet + d.devnet }))} height={150} format={(v) => t("tokensN", { n: num(v) })} />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="card p-6" data-testid="transparency-recent">
          <h2 className="font-display text-lg font-semibold">{t("recentTitle")}</h2>
          <p className="mt-1 text-xs text-fg-muted">{t("recentNote")}</p>
          {data.recent.length === 0 ? (
            <EmptyState className="mt-4" icon={<Coins className="size-5" />} title={t("recentEmpty")} />
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {data.recent.map((r) => (
                <li key={`${r.network}:${r.mint}`} className="flex items-center gap-3 py-3">
                  <TokenIcon src={r.image} symbol={r.symbol} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.name} <span className="text-fg-muted"><bdi dir="ltr">{r.symbol}</bdi></span></span>
                    <span className="block text-xs text-fg-subtle">{date(r.createdAt)}</span>
                  </span>
                  <Badge tone={r.network === "mainnet" ? "positive" : "warning"}>{r.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
                  <a href={explorerUrl("tx", r.signature, r.network)} target="_blank" rel="noopener noreferrer" className="hit inline-flex items-center gap-1 text-xs text-accent hover:underline">{t("tx")} <ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-6" data-testid="transparency-fees">
          <h2 className="font-display text-lg font-semibold">{t("feesTitle")}</h2>
          <p className="mt-1 text-xs text-fg-muted">{t("feesNote")}{data.fees.refundedLamports !== "0" && ` ${t("feesRefunded", { amount: `\u2068${sol(data.fees.refundedLamports)}\u2069` })}`}</p>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-fg-subtle">{t("last30")}</p><p className="mt-1 font-medium tabular"><bdi dir="ltr">{sol(data.fees.last30Lamports)}</bdi></p><p className="text-xs text-fg-muted">{t("feesCount", { n: num(data.fees.last30Count) })}</p></div>
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-fg-subtle">{t("treasury")}</p><div className="mt-1">{data.fees.treasury ? <AddressCell value={data.fees.treasury} net="mainnet" /> : <span className="text-fg-muted">{t("noTreasury")}</span>}</div></div>
          </div>
          {data.fees.receipts.length === 0 ? (
            <EmptyState className="mt-4" icon={<Receipt className="size-5" />} title={t("feesEmpty")} />
          ) : (
            <ul className="mt-4 divide-y divide-border text-sm">
              {data.fees.receipts.map((r) => (
                <li key={r.receipt} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1 text-xs text-fg-muted"><span className="block"><bdi className="font-mono text-fg-subtle">{r.receipt}</bdi></span>{date(r.paidAt)}</span>
                  <span className="tabular"><bdi dir="ltr">{sol(r.lamports)}</bdi></span>
                  <a href={explorerUrl("tx", r.signature, "mainnet")} target="_blank" rel="noopener noreferrer" className="hit inline-flex items-center gap-1 text-xs text-accent hover:underline">{t("tx")} <ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <OfficialWallets />

      <section className="card overflow-hidden" data-testid="transparency-programs">
        <div className="p-6 pb-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><FileCode2 className="size-5 text-accent" />{t("programsTitle")}</h2>
          <p className="mt-1 text-xs text-fg-muted">{t("programsNote")}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-border text-xs text-fg-subtle"><th className="px-6 py-2.5 text-start font-medium">{t("program")}</th><th className="px-6 py-2.5 text-start font-medium">{t("address")}</th><th className="px-6 py-2.5 text-start font-medium">{t("network")}</th></tr></thead>
            <tbody>
              {PROGRAMS(launchpadProgram).map((p) => (
                <tr key={p.id} className="border-b border-border/60 last:border-0">
                  <td className="whitespace-nowrap px-6 py-3 font-medium" dir="ltr">{p.name}</td>
                  <td className="px-6 py-3"><AddressCell value={p.id} net={p.net} /></td>
                  <td className="px-6 py-3"><Badge tone={p.net === "mainnet" ? "positive" : "warning"}>{p.net === "mainnet" ? "Mainnet" : "Devnet"}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-xs text-fg-subtle">{t("generated", { time: date(data.generatedAt) })}</p>
    </div>
  );
}
