"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Gauge, ShieldAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Notice, Stat } from "@/components/ui/misc";
import { api } from "@/lib/client/api";
import { formatNumber, shortAddress } from "@/lib/utils";
import { portfolioRisk, scoreBatches, SCORED_LIMIT, withScores, type RiskPosition, type TokenScore } from "@/lib/intel/portfolio-risk";

type Res = { positions: RiskPosition[]; summary: ReturnType<typeof portfolioRisk>; scoredLimit: number; failed: number };
const TONE = { lower: "positive", moderate: "neutral", elevated: "warning", high: "negative" } as const;

/** On demand (it runs a Trust Score per token): value-weighted risk of the user's holdings. Educational, not advice. */
export function PortfolioRisk({ network, positions }: { network: string; positions: { mint: string; symbol: string | null; valueUsd: number | null; likelyNft: boolean }[] }) {
  const t = useTranslations("portfolioRisk");
  const tt = useTranslations("trustScore");
  const locale = useLocale();
  const [res, setRes] = useState<Res | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const held = positions.filter((p) => !p.likelyNft).slice(0, 200);
      const scores: TokenScore[] = [];
      let failed = 0;
      // One after the other: each score reads the chain several times.
      for (const mints of scoreBatches(held)) {
        const r = await api<{ scores: TokenScore[]; failed: string[] }>("/api/portfolio/risk", { method: "POST", json: { network, mints } });
        scores.push(...r.scores);
        failed += r.failed.length;
      }
      const all = withScores(held, scores);
      setRes({ positions: all, summary: portfolioRisk(all), scoredLimit: SCORED_LIMIT, failed });
    }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  const sym = (mint: string) => res?.positions.find((p) => p.mint === mint)?.symbol ?? shortAddress(mint, 4, 4);
  const pct = (n: number) => `${formatNumber(n, locale, { maxFrac: 1 })}%`;

  return (
    <Card data-testid="portfolio-risk">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div><CardTitle className="flex items-center gap-2"><Gauge className="size-4" /> {t("title")}</CardTitle><CardDescription className="mt-1">{t("description")}</CardDescription></div>
        <Button variant="secondary" size="sm" loading={busy} onClick={run} data-testid="portfolio-risk-run">{res ? t("rerun") : t("run")}</Button>
      </CardHeader>
      {res && (
        <CardContent className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label={t("score")} value={<span data-testid="portfolio-risk-score">{res.summary.weightedScore == null ? "—" : formatNumber(Math.round(res.summary.weightedScore), locale)}</span>} sub={t("scoreSub")} />
            <Stat label={t("riskyShare")} value={pct(res.summary.byClass.elevated + res.summary.byClass.high)} sub={t("riskySub")} />
            <Stat label={t("largest")} value={res.summary.concentrationMint ? pct(res.summary.concentrationPct) : "—"} sub={res.summary.concentrationMint ? sym(res.summary.concentrationMint) : undefined} />
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
            {(["lower", "moderate", "elevated", "high", "unscored"] as const).map((k) => <div key={k} style={{ width: `${res.summary.byClass[k]}%` }} className={k === "lower" ? "bg-positive" : k === "moderate" ? "bg-signal" : k === "elevated" ? "bg-warning" : k === "high" ? "bg-negative" : "bg-fg-subtle/40"} />)}
          </div>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">{(["lower", "moderate", "elevated", "high", "unscored"] as const).map((k) => <span key={k}>{t(`class.${k}`)}: {pct(res.summary.byClass[k])}</span>)}</p>
          {res.failed > 0 && <Notice tone="warning">{t("failed", { n: res.failed })}</Notice>}
          {res.summary.flags.map((f) => <Notice key={f} tone={f === "unpriced" ? "neutral" : "warning"} icon={<ShieldAlert className="size-4" />}>{t(`flag.${f}`, { n: res.summary.unpriced })}</Notice>)}
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {res.positions.filter((p) => !p.reference && p.valueUsd != null).slice(0, res.scoredLimit).map((p) => (
              <li key={p.mint} className="flex items-center gap-3 px-4 py-2.5">
                <Link href={`/app/trust/${p.mint}?network=${network}`} className="min-w-0 flex-1 truncate hover:text-accent">{p.symbol ?? shortAddress(p.mint, 4, 4)}</Link>
                {p.riskClass ? <Badge tone={TONE[p.riskClass]}>{tt(`class.${p.riskClass}`)} · {p.score}</Badge> : <Badge tone="neutral">{t("class.unscored")}</Badge>}
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-fg-subtle">{t("disclaimer", { n: res.scoredLimit })}</p>
        </CardContent>
      )}
    </Card>
  );
}
