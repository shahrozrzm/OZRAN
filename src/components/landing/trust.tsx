"use client";
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { Activity, ArrowUpRight, Blocks, CircleSlash, FileCode2, HandCoins, KeyRound, Landmark, PenLine, ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, fromBaseUnits } from "@/lib/utils";
import { Reveal } from "./sections";

/** Third-party Solana programs and wallets OZRAN builds for. Names only: OZRAN is not affiliated with them. */
const STACK = ["Solana", "Jupiter", "Raydium", "Metaplex", "Squads", "Phantom", "Solflare"];

export function TrustStrip() {
  const t = useTranslations("landing.trust");
  return (
    <section className="border-t border-border py-10" data-testid="trust-strip">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <p className="text-center text-[11px] font-medium uppercase tracking-[0.22em] text-fg-subtle">{t("integrations")}</p>
        <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-4" dir="ltr">
          {STACK.map((name, i) => (
            <motion.li
              key={name}
              initial={{ opacity: 0, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.05, duration: 0.5 }}
              className="font-display text-lg font-semibold tracking-tight text-fg-muted/80 transition-colors hover:text-fg sm:text-xl"
            >
              {name}
            </motion.li>
          ))}
        </ul>
        <p className="mx-auto mt-6 max-w-2xl text-center text-xs leading-relaxed text-fg-subtle">{t("integrationsNote")}</p>
      </div>
    </section>
  );
}

type Network = { slot: number; blockHeight: number | null; epoch: number; epochProgress: number | null; tps: number | null; readAt: string };

function Figure({ label, value, mono, wide }: { label: string; value: React.ReactNode; mono?: boolean; wide?: boolean }) {
  return (
    <div className={cn("rounded-2xl border border-border bg-surface-2/40 p-4 sm:p-5", wide && "col-span-2 sm:col-span-1")}>
      <p className="text-xs text-fg-subtle">{label}</p>
      <p className={cn("mt-2 truncate font-display text-xl font-semibold tracking-tight tabular sm:text-3xl", mono && "font-mono text-lg sm:text-2xl")}><bdi dir="ltr">{value}</bdi></p>
    </div>
  );
}

/** Live Solana mainnet figures: proof the page is wired to the real network, not a mock. */
export function LiveNetwork() {
  const t = useTranslations("landing.network");
  const locale = useLocale();
  const { data, error } = useApi<Network>("/api/platform/network", { refreshMs: 6000 });
  const n = (v: number | null | undefined) => (v == null ? "—" : new Intl.NumberFormat(locale).format(v));
  const time = data ? new Intl.DateTimeFormat(locale, { timeStyle: "medium" }).format(new Date(data.readAt)) : null;
  const pct = data?.epochProgress != null ? Math.round(data.epochProgress * 1000) / 10 : null;
  return (
    <section className="border-t border-border py-24" data-testid="live-network">
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-5 sm:px-8 lg:grid-cols-[0.9fr_1.1fr]">
        <Reveal>
          <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.2em] text-accent">{t("eyebrow")}</p>
          <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-[1.08]">{t("title")}</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-fg-muted">{t("body")}</p>
          <Link href="/status" className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline">
            {t("statusLink")} <ArrowUpRight className="size-4 rtl:-scale-x-100" />
          </Link>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="card relative overflow-hidden p-5 sm:p-6">
            <div className="pointer-events-none absolute -end-20 -top-20 size-64 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--positive)_14%,transparent),transparent_70%)]" />
            <div className="relative mb-5 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-sm font-medium">
                <Activity className="size-4 text-accent" /> {t("mainnet")}
              </span>
              {error && !data ? (
                <Badge tone="warning">{t("unavailable")}</Badge>
              ) : (
                <span className="flex items-center gap-2 text-xs font-medium text-positive">
                  <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-positive opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-positive" /></span>
                  {t("live")}
                </span>
              )}
            </div>
            <div className="relative grid grid-cols-2 gap-3 [&>*]:min-w-0">
              <Figure label={t("slot")} value={<motion.span key={data?.slot} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }}>{n(data?.slot)}</motion.span>} mono wide />
              <Figure label={t("blockHeight")} value={n(data?.blockHeight)} mono wide />
              <Figure label={t("tps")} value={n(data?.tps)} />
              <Figure label={t("epoch", { epoch: data ? n(data.epoch) : "—" })} value={pct == null ? "—" : `${new Intl.NumberFormat(locale).format(pct)}%`} />
            </div>
            <div className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <motion.div className="h-full rounded-full bg-metal" initial={{ width: 0 }} animate={{ width: `${pct ?? 0}%` }} transition={{ duration: 1.2, ease: "easeOut" }} />
            </div>
            <p className="relative mt-4 text-[11px] text-fg-subtle" data-testid="network-read-at">{time ? t("readAt", { time }) : t("loading")}</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function AddressRow({ value, network }: { value: string; network: "devnet" | "mainnet" }) {
  const t = useTranslations("landing.verify");
  return (
    <div className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-surface-2/40 px-3 py-2">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg-muted" dir="ltr" title={value}>{value}</code>
      <CopyButton value={value} />
      <a href={explorerUrl("address", value, network)} target="_blank" rel="noopener noreferrer" className="hit inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline">
        {t("explorer")} <ArrowUpRight className="size-3.5 rtl:-scale-x-100" />
      </a>
    </div>
  );
}

/** "Don't trust, verify": the addresses that matter, each one a link to a public explorer. */
export function VerifySection({ programId }: { programId: string }) {
  const t = useTranslations("landing.verify");
  // Loaded in the browser so the landing page itself can be served as static HTML.
  const fee = useApi<{ lamports: string; treasury: string | null; configured: boolean }>("/api/tokens/fees?network=mainnet").data;
  const charged = !!fee?.configured && !!fee.treasury && BigInt(fee.lamports) > 0n;
  const treasury = charged ? fee!.treasury : null;
  const feeSol = charged ? fromBaseUnits(fee!.lamports, 9) : null;
  const never = [
    { k: "seed", icon: KeyRound },
    { k: "sign", icon: PenLine },
    { k: "custody", icon: HandCoins },
    { k: "invent", icon: CircleSlash },
  ];
  return (
    <section className="border-t border-border py-24" data-testid="verify-section">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Reveal className="mb-12 max-w-2xl">
          <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.2em] text-accent">{t("eyebrow")}</p>
          <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-[1.08]">{t("title")}</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-fg-muted">{t("body")}</p>
        </Reveal>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Reveal>
            <div className="card h-full p-6">
              <div className="flex items-center justify-between gap-2"><FileCode2 className="size-5 text-accent" /><Badge tone="warning">Devnet</Badge></div>
              <p className="mt-4 font-display text-lg font-semibold">{t("program")}</p>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t("programNote")}</p>
              <AddressRow value={programId} network="devnet" />
            </div>
          </Reveal>
          <Reveal delay={0.06}>
            <div className="card h-full p-6">
              <div className="flex items-center justify-between gap-2"><Landmark className="size-5 text-accent" /><Badge tone="positive">Mainnet</Badge></div>
              <p className="mt-4 font-display text-lg font-semibold">{t("treasury")}</p>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">{treasury && feeSol ? t("treasuryNote", { fee: feeSol }) : t("treasuryNone")}</p>
              {treasury && <AddressRow value={treasury} network="mainnet" />}
              <Link href="/fees" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">{t("feesLink")} <ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
            </div>
          </Reveal>
          <Reveal delay={0.12}>
            <div className="card h-full p-6">
              <div className="flex items-center justify-between gap-2"><Blocks className="size-5 text-accent" /></div>
              <p className="mt-4 font-display text-lg font-semibold">{t("stack")}</p>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t("stackNote")}</p>
              <Link href="/docs" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">{t("docsLink")} <ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
            </div>
          </Reveal>
        </div>
        <Reveal delay={0.1}>
          <div className="mt-4 rounded-[24px] border border-border bg-surface p-6 sm:p-8">
            <p className="flex items-center gap-2 font-display text-lg font-semibold"><ShieldCheck className="size-5 text-positive" /> {t("neverTitle")}</p>
            <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {never.map((it) => (
                <li key={it.k} className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2"><it.icon className="size-4 text-accent" /></span>
                  <span className="text-sm leading-relaxed text-fg-muted">{t(`never.${it.k}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
