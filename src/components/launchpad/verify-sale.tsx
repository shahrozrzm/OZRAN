"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ScanLine, ShieldCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { Address, EmptyState, ErrorState, Progress, Skeleton } from "@/components/ui/misc";
import { GlowCard, LiveDot } from "@/components/ui/live";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber, cn, shortAddress } from "@/lib/utils";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { networkParam } from "@/components/scanner/use-scan-network";
import { SaleRoom } from "./sale-room";

type Row = { sale: string; tokenMint: string; phase: string; totalRaised: string; hardCap: string; softCap: string; contributors: number; grade: string | null; score: number | null };
const GRADE_TONE: Record<string, "positive" | "accent" | "warning" | "negative"> = { A: "positive", B: "accent", C: "warning", D: "negative" };

/** "Verify any sale": paste an OZRAN sale address (listed here or not) and get its live room and Integrity Passport. */
export function VerifySale() {
  const t = useTranslations("saleRoom");
  const params = useSearchParams();
  const router = useRouter();
  const [network, setNetwork] = useState<"devnet" | "mainnet">(networkParam(params.get("network")) ?? "devnet");
  const [input, setInput] = useState(params.get("sale") ?? "");
  const current = params.get("sale");
  const valid = isValidSolanaAddress(input.trim());

  function go(sale: string, net = network) {
    const q = new URLSearchParams({ network: net, sale });
    router.replace(`?${q}`, { scroll: false });
  }

  return (
    <div className="grid gap-6">
      <Card className="lp-hero overflow-hidden">
        <CardContent className="grid gap-4 pt-6">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent"><ShieldCheck className="size-6" /></span>
            <div>
              <h2 className="font-display text-xl font-semibold">{t("verifyTitle")}</h2>
              <p className="text-sm text-fg-muted">{t("verifyIntro")}</p>
            </div>
          </div>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (valid) go(input.trim()); }}>
            <Select aria-label={t("network")} value={network} onChange={(e) => setNetwork(e.target.value as "devnet" | "mainnet")} className="w-36">
              <option value="devnet">Devnet</option><option value="mainnet">Mainnet</option>
            </Select>
            <Input aria-label={t("saleAddress")} placeholder={t("saleAddress")} value={input} onChange={(e) => setInput(e.target.value)} className="min-w-64 flex-1 font-mono text-sm placeholder:font-sans" dir="ltr" data-testid="verify-input" />
            <Button type="submit" variant="metal" disabled={!valid} data-testid="verify-submit"><ScanLine /> {t("verify")}</Button>
          </form>
        </CardContent>
      </Card>

      {current && isValidSolanaAddress(current) && (
        <motion.div key={current} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <SaleRoom network={networkParam(params.get("network")) ?? "devnet"} sale={current} />
        </motion.div>
      )}

      <AllSales network={network} onPick={(s) => { setInput(s); go(s); window.scrollTo({ top: 0, behavior: "smooth" }); }} active={current} />
    </div>
  );
}

function AllSales({ network, onPick, active }: { network: "devnet" | "mainnet"; onPick: (sale: string) => void; active: string | null }) {
  const t = useTranslations("saleRoom");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ items: Row[] }>(`/api/launchpad/sales?network=${network}`, { refreshMs: 60_000 });
  return (
    <section className="grid gap-3">
      <h3 className="flex items-center gap-2 font-display text-lg font-semibold"><LiveDot tone="signal" />{t("allSales")}</h3>
      <p className="-mt-2 text-xs text-fg-subtle">{t("allSalesNote")}</p>
      {error ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36" />)}</div>
      ) : !data.items.length ? <EmptyState title={t("noSalesOnNetwork")} /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="all-sales">
          {data.items.map((r, i) => {
            const pct = Number(r.hardCap) ? (Number(r.totalRaised) / Number(r.hardCap)) * 100 : 0;
            return (
              <motion.div key={r.sale} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <GlowCard>
                  {/* The whole card opens the sale, through a full-size button behind the content; the address keeps its own
                      copy button on top, so no control is nested inside another (WCAG 4.1.2). */}
                  <div className={cn("relative grid h-full w-full gap-3 rounded-[inherit] border border-border bg-surface/70 p-4 text-start backdrop-blur transition-colors hover:border-border-strong", active === r.sale && "border-accent")}>
                    <button type="button" onClick={() => onPick(r.sale)} aria-pressed={active === r.sale} aria-label={t("openSale", { sale: shortAddress(r.sale, 5, 5) })} className="absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
                    <div className="pointer-events-none relative flex items-center justify-between gap-2">
                      <Address value={r.sale} head={5} tail={5} className="pointer-events-auto text-sm" />
                      {r.grade && <Badge tone={GRADE_TONE[r.grade]}>{t("grade", { grade: r.grade, score: formatNumber(r.score ?? 0, locale) })}</Badge>}
                    </div>
                    <div className="pointer-events-none relative flex items-center gap-2 text-xs text-fg-muted">
                      {r.phase === "live" && <LiveDot />}<span>{t(`phase.${r.phase}`)}</span><span>·</span>
                      <span>{t("contributorsN", { n: r.contributors })}</span>
                    </div>
                    <Progress value={pct} tone={r.phase === "live" ? "positive" : "metal"} label={t("raised")} className="pointer-events-none" />
                    <p className="pointer-events-none relative tabular text-xs text-fg-subtle">{formatNumber(Number(r.totalRaised) / 1e9, locale, { maxFrac: 3 })} / {formatNumber(Number(r.hardCap) / 1e9, locale, { maxFrac: 3 })} SOL</p>
                  </div>
                </GlowCard>
              </motion.div>
            );
          })}
        </div>
      )}
    </section>
  );
}
