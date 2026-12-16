"use client";
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Download, FileJson, FlaskConical, RotateCcw, TrendingUp } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Notice, Stat } from "@/components/ui/misc";
import { AllocationDonut, MultiLine } from "@/components/charts/simple-charts";
import { api } from "@/lib/client/api";
import { cn, formatNumber, formatUsd } from "@/lib/utils";
import { DEFAULT_CURVE_INPUT, curveToCsv, runCurve, type CurveSimError, type CurveSimInput, type CurveSimResult } from "@/lib/sim/curve";

type Form = Record<keyof CurveSimInput, string>;
const toForm = (i: CurveSimInput): Form => Object.fromEntries(Object.entries(i).map(([k, v]) => [k, String(v)])) as Form;
const parse = (f: Form): Record<string, unknown> => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() === "" ? Number.NaN : Number(v)]));

const GROUPS: { title: string; fields: (keyof CurveSimInput)[] }[] = [
  { title: "groupCurve", fields: ["totalSupply", "curvePct", "sellThroughPct", "virtualSol", "graduationSol", "reserveSol"] },
  { title: "groupFees", fields: ["platformFeeBps", "creatorFeeBps"] },
  { title: "groupMarket", fields: ["buyVolumeSol", "sellVolumeSol", "trades", "solUsd"] },
];

function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Bonding-curve mode of the simulator: the program's own curve math on a hypothetical order flow. */
export function CurveSimulator() {
  const t = useTranslations("launchSim.curve");
  const ts = useTranslations("launchSim");
  const locale = useLocale();
  const [form, setForm] = useState<Form>(() => toForm(DEFAULT_CURVE_INPUT));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const out = useMemo(() => runCurve(parse(form)), [form]);
  const errors: CurveSimError[] = out.ok ? [] : out.errors;
  const errFor = (field: string) => errors.filter((e) => e.field === field);
  const set = (k: keyof CurveSimInput, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const exportJson = async () => {
    setExporting(true); setExportError(null);
    try {
      const r = await api<CurveSimResult>("/api/simulator", { method: "POST", json: { mode: "curve", ...parse(form) } });
      download("ozran-curve-simulation.json", JSON.stringify({ disclaimer: t("disclaimer"), generatedAt: new Date().toISOString(), result: r }, null, 2), "application/json");
    } catch (e) { setExportError((e as Error).message); } finally { setExporting(false); }
  };

  return (
    <div className="space-y-6" data-testid="curve-sim">
      <Notice tone="warning" icon={<FlaskConical />} title={t("disclaimerTitle")}><span data-testid="curve-sim-disclaimer">{t("disclaimer")}</span></Notice>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>{ts("inputs")}</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setForm(toForm(DEFAULT_CURVE_INPUT))} data-testid="csim-reset"><RotateCcw />{ts("reset")}</Button>
          </CardHeader>
          <CardContent className="space-y-5">
            {GROUPS.map((g) => (
              <fieldset key={g.title} className="space-y-3">
                <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-fg-subtle">{t(g.title)}</legend>
                <div className="grid grid-cols-2 gap-3">
                  {g.fields.map((k) => {
                    const fe = errFor(k);
                    return (
                      <div key={k} className="space-y-1">
                        <Label htmlFor={`csim-${k}`} className="text-xs">{t(`field.${k}`)}</Label>
                        <Input id={`csim-${k}`} data-testid={`csim-${k}`} value={form[k]} onChange={(e) => set(k, e.target.value)} inputMode="decimal"
                          dir="ltr" aria-invalid={fe.length > 0} className="h-10 tabular" maxLength={24} />
                        {fe.map((e) => <p key={e.code} className="text-[11px] text-negative" role="alert" data-testid={`csim-error-${e.code}`}>{t(`error.${e.code}`)}</p>)}
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            {errFor("curve").map((e) => <p key={e.code} className="text-xs text-negative" role="alert" data-testid={`csim-error-${e.code}`}>{t(`error.${e.code}`)}</p>)}
            <p className="text-[11px] leading-relaxed text-fg-subtle">{t("feesNote")}</p>
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-6">
          {!out.ok ? (
            <Card data-testid="csim-invalid"><CardContent className="space-y-2 py-8 text-center"><AlertTriangle className="mx-auto size-6 text-warning" /><p className="font-medium">{ts("invalidTitle")}</p><p className="text-sm text-fg-muted">{ts("invalidBody", { count: errors.length })}</p></CardContent></Card>
          ) : <CurveResults r={out.result} locale={locale} />}
          {out.ok && (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => download("ozran-curve-simulation.csv", curveToCsv(out.result), "text/csv")} data-testid="csim-csv"><Download />{ts("exportCsv")}</Button>
                <Button variant="secondary" size="sm" onClick={exportJson} loading={exporting} data-testid="csim-json"><FileJson />{ts("exportJson")}</Button>
                <Button asChild variant="metal" size="sm" className="ms-auto"><Link href="/app/launchpad/curves/new"><TrendingUp />{t("createCta")}</Link></Button>
                {exportError && <p className="text-xs text-negative" role="alert">{exportError}</p>}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function CurveResults({ r, locale }: { r: CurveSimResult; locale: string }) {
  const t = useTranslations("launchSim.curve");
  const ts = useTranslations("launchSim");
  const usd = (v: number) => formatUsd(v, locale, { compact: true });
  // Curve prices are tiny (1e-8 SOL); exponent form keeps them readable in a narrow tile.
  const sol = (v: number) => `${v !== 0 && Math.abs(v) < 1e-4 ? v.toPrecision(4) : formatNumber(v, locale, { maxFrac: 4 })} SOL`;
  const pct = (v: number) => `${formatNumber(v, locale, { maxFrac: 2 })}%`;
  const n = (v: number) => formatNumber(v, locale, { maxFrac: 2, compact: Math.abs(v) >= 1e6 });
  const p = r.plan;
  return (
    <div className="space-y-6" data-testid="csim-results">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><CardContent><Stat label={t("kpi.startPrice")} value={<span dir="ltr" data-testid="csim-start-price">{sol(p.startPriceSol)}</span>} sub={<span dir="ltr">{usd(p.startFdvUsd)} FDV</span>} /></CardContent></Card>
        <Card><CardContent><Stat label={t("kpi.gradPrice")} value={<span dir="ltr" data-testid="csim-grad-price">{sol(p.graduationPriceSol)}</span>} sub={<span dir="ltr">×{formatNumber(p.priceMultiple, locale, { maxFrac: 2 })}</span>} /></CardContent></Card>
        <Card><CardContent><Stat label={t("kpi.gradFdv")} value={<span dir="ltr" data-testid="csim-grad-fdv">{usd(p.graduationFdvUsd)}</span>} sub={t("kpi.cost", { value: sol(p.costToGraduateSol) })} /></CardContent></Card>
        <Card><CardContent><Stat label={t("kpi.pool")} value={<span dir="ltr" data-testid="csim-pool-sol">{sol(p.poolSol)}</span>} sub={t("kpi.poolTokens", { value: pct(p.poolTokensPct) })} /></CardContent></Card>
      </div>

      {r.warnings.length > 0 && (
        <Card data-testid="csim-warnings">
          <CardHeader><CardTitle>{ts("warningsTitle")}</CardTitle></CardHeader>
          <CardContent><ul className="space-y-2">{r.warnings.map((w) => (
            <li key={w.code} className="flex gap-2 text-sm" data-testid={`csim-warning-${w.code}`}><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" /><span>{t(`warning.${w.code}`, { value: formatNumber(w.value, locale, { maxFrac: 2 }) })}</span></li>
          ))}</ul></CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
        <Card>
          <CardHeader className="flex-col gap-1"><CardTitle>{t("splitTitle")}</CardTitle><CardDescription>{t("splitNote")}</CardDescription></CardHeader>
          <CardContent data-testid="csim-split">
            <AllocationDonut format="pct" data={[
              { label: t("split.sold"), value: Math.round(p.soldAtGraduationPct * 100) / 100 },
              { label: t("split.pool"), value: Math.round(p.poolTokensPct * 100) / 100 },
              { label: t("split.burned"), value: Math.round(p.burnedAtMigrationPct * 100) / 100 },
              { label: t("split.creator"), value: Math.round(p.creatorKeepsPct * 100) / 100 },
            ].filter((x) => x.value > 0)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-col gap-1"><CardTitle>{t("curveTitle")}</CardTitle><CardDescription>{t("curveNote")}</CardDescription></CardHeader>
          <CardContent>
            <MultiLine series={[{ label: t("priceLabel"), values: r.curve.map((c) => (c.priceSol / p.startPriceSol - 1) * 100) }]}
              format={(v) => `+${formatNumber(v, locale, { maxFrac: 1 })}%`} xLabel={(i) => sol(r.curve[i]?.raisedSol ?? 0)} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-col gap-1"><CardTitle>{ts("compareTitle")}</CardTitle><CardDescription>{t("compareNote")}</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <MultiLine series={r.scenarios.map((s) => ({ label: ts(`scenario.${s.id}`), values: s.path.map((x) => x.progressPct) }))}
            height={160} format={(v) => pct(v)} xLabel={(i) => ts("round", { n: i })} />
          <div className="overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" tabIndex={0}>
            <table className="w-full min-w-[520px] text-sm" data-testid="csim-compare">
              <thead><tr className="border-b border-border text-xs text-fg-subtle"><th className="py-2 text-start font-medium">{ts("metric")}</th>{r.scenarios.map((s) => <th key={s.id} className="py-2 text-end font-medium">{ts(`scenario.${s.id}`)} <Badge className="ms-1">{t("estimate")}</Badge></th>)}</tr></thead>
              <tbody className="tabular">
                {([
                  ["buy", (s) => sol(s.buySol)], ["sell", (s) => sol(s.sellSol)],
                  ["graduated", (s) => s.graduated ? <span className="text-positive">{t("gradAt", { n: s.graduatedAtStep ?? 0 })}</span> : <span className="text-fg-muted">{t("notGraduated", { pct: pct(s.progressPct) })}</span>],
                  ["final", (s) => sol(s.finalPriceSol)], ["change", (s) => <span className={s.changePct >= 0 ? "text-positive" : "text-negative"}>{s.changePct >= 0 ? "+" : ""}{pct(s.changePct)}</span>],
                  ["drawdown", (s) => pct(s.maxDrawdownPct)], ["sold", (s) => pct(s.tokensSoldPct)],
                  ["platformFees", (s) => sol(s.platformFeesSol)], ["creatorFees", (s) => sol(s.creatorFeesSol)],
                ] as [string, (s: CurveSimResult["scenarios"][number]) => React.ReactNode][]).map(([k, f]) => (
                  <tr key={k} className="border-b border-border/60 last:border-0"><td className="py-2 text-fg-muted">{t(`cmp.${k}`)}</td>{r.scenarios.map((s) => <td key={s.id} className="py-2 text-end" dir="ltr" data-testid={`csim-${s.id}-${k}`}>{f(s)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col gap-1"><CardTitle>{t("firstBuyTitle")}</CardTitle><CardDescription>{t("firstBuyNote")}</CardDescription></CardHeader>
        <CardContent className="overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" tabIndex={0}>
          <table className="w-full min-w-[420px] text-sm" data-testid="csim-impact">
            <thead><tr className="border-b border-border text-xs text-fg-subtle"><th className="py-2 text-start font-medium">{ts("trade")}</th><th className="py-2 text-end font-medium">{t("tokensOut")}</th><th className="py-2 text-end font-medium">{t("ofSupply")}</th><th className="py-2 text-end font-medium">{ts("priceImpact")}</th></tr></thead>
            <tbody className="tabular">{r.impact.map((i) => (
              <tr key={i.solIn} className="border-b border-border/60 last:border-0">
                <td className="py-1.5" dir="ltr">{sol(i.solIn)}{i.capped && <Badge tone="warning" className="ms-2">{t("capped")}</Badge>}</td>
                <td className="py-1.5 text-end" dir="ltr">{n(i.tokensOut)}</td>
                <td className={cn("py-1.5 text-end", i.supplyPct > 3 ? "text-warning" : "")} dir="ltr">{pct(i.supplyPct)}</td>
                <td className="py-1.5 text-end" dir="ltr">{pct(i.priceImpactPct)}</td>
              </tr>
            ))}</tbody>
          </table>
        </CardContent>
      </Card>
      <p className="text-xs leading-relaxed text-fg-subtle">{t("modelNote")}</p>
    </div>
  );
}
