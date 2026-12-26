"use client";
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Download, FileJson, FlaskConical, Printer, RotateCcw, Wand2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Notice, Stat, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { CurveSimulator } from "./curve-simulator";
import { AllocationDonut, MultiLine } from "@/components/charts/simple-charts";
import { api } from "@/lib/client/api";
import { cn, formatNumber, formatUsd } from "@/lib/utils";
import { DEFAULT_INPUT, run, toCsv, type SimError, type SimInput, type SimResult } from "@/lib/sim/launch";

type Form = Record<keyof SimInput, string>;
const toForm = (i: SimInput): Form => Object.fromEntries(Object.entries(i).map(([k, v]) => [k, String(v)])) as Form;
const TEXT = new Set<keyof SimInput>(["name", "symbol"]);
const parse = (f: Form): Record<string, unknown> => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, TEXT.has(k as keyof SimInput) ? v : v.trim() === "" ? Number.NaN : Number(v)]));

const GROUPS: { title: string; fields: (keyof SimInput)[] }[] = [
  { title: "groupToken", fields: ["name", "symbol", "totalSupply"] },
  { title: "groupLiquidity", fields: ["initialPriceSol", "liquiditySol", "liquidityTokens", "feeBps"] },
  { title: "groupAllocation", fields: ["creatorPct", "communityPct", "marketingPct", "teamPct", "vestingMonths"] },
  { title: "groupMarket", fields: ["buyVolumeSol", "sellVolumeSol", "buyers", "solUsd"] },
];

function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** The simulator page: a fixed-pool launch (constant-product pool) or an OZRAN bonding-curve launch. */
export function LaunchSimulator() {
  const t = useTranslations("launchSim");
  return (
    <Tabs defaultValue="pool">
      <TabsList className="mb-4">
        <TabsTrigger value="pool" data-testid="sim-mode-pool">{t("mode.pool")}</TabsTrigger>
        <TabsTrigger value="curve" data-testid="sim-mode-curve">{t("mode.curve")}</TabsTrigger>
      </TabsList>
      <TabsContent value="pool"><PoolSimulator /></TabsContent>
      <TabsContent value="curve"><CurveSimulator /></TabsContent>
    </Tabs>
  );
}

function PoolSimulator() {
  const t = useTranslations("launchSim");
  const locale = useLocale();
  const [form, setForm] = useState<Form>(() => toForm(DEFAULT_INPUT));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const out = useMemo(() => run(parse(form)), [form]);
  const errors: SimError[] = out.ok ? [] : out.errors;
  const errFor = (field: string) => errors.filter((e) => e.field === field);
  const set = (k: keyof SimInput, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const n = (v: number, maxFrac = 2) => formatNumber(v, locale, { maxFrac, compact: Math.abs(v) >= 1e6 });
  const sol = (v: number) => `${formatNumber(v, locale, { maxFrac: v !== 0 && Math.abs(v) < 0.001 ? 10 : 4, compact: Math.abs(v) >= 1e6 })} SOL`;
  const pct = (v: number) => `${formatNumber(v, locale, { maxFrac: 2 })}%`;
  const errText = (e: SimError) => t(`error.${e.code}`, { sum: e.params?.sum ?? 0, poolPrice: e.params?.poolPrice != null ? e.params.poolPrice.toPrecision(4) : "" });

  const matchPrice = () => {
    const p = Number(form.initialPriceSol), s = Number(form.liquiditySol);
    if (p > 0 && s > 0) set("liquidityTokens", String(Math.round(s / p)));
  };
  const exportJson = async () => {
    setExporting(true); setExportError(null);
    try {
      // The server re-validates and runs the same engine, so the exported report is what the rules give.
      const r = await api<SimResult>("/api/simulator", { method: "POST", json: parse(form) });
      download(`ozran-simulation-${(form.symbol || "token").toLowerCase()}.json`, JSON.stringify({ disclaimer: t("disclaimer"), generatedAt: new Date().toISOString(), result: r }, null, 2), "application/json");
    } catch (e) { setExportError((e as Error).message); } finally { setExporting(false); }
  };

  return (
    <div className="space-y-6" data-testid="launch-sim">
      <Notice tone="warning" icon={<FlaskConical />} title={t("disclaimerTitle")}><span data-testid="sim-disclaimer">{t("disclaimer")}</span></Notice>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>{t("inputs")}</CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setForm(toForm(DEFAULT_INPUT))} data-testid="sim-reset"><RotateCcw />{t("reset")}</Button>
          </CardHeader>
          <CardContent className="space-y-5">
            {GROUPS.map((g) => (
              <fieldset key={g.title} className="space-y-3">
                <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-fg-subtle">{t(g.title)}</legend>
                <div className="grid grid-cols-2 gap-3">
                  {g.fields.map((k) => {
                    const fe = errFor(k);
                    return (
                      <div key={k} className={cn("space-y-1", TEXT.has(k) || k === "totalSupply" ? "col-span-2 sm:col-span-1 xl:col-span-2" : "")}>
                        <Label htmlFor={`sim-${k}`} className="text-xs">{t(`field.${k}`)}</Label>
                        <Input id={`sim-${k}`} data-testid={`sim-${k}`} value={form[k]} onChange={(e) => set(k, e.target.value)} inputMode={TEXT.has(k) ? "text" : "decimal"}
                          dir="ltr" aria-invalid={fe.length > 0} className="h-10 tabular" maxLength={TEXT.has(k) ? 32 : 24} />
                        {fe.map((e) => <p key={e.code} className="text-[11px] text-negative" role="alert" data-testid={`sim-error-${e.code}`}>{errText(e)}</p>)}
                      </div>
                    );
                  })}
                </div>
                {g.title === "groupLiquidity" && (
                  <>
                    {errFor("liquidity").map((e) => <p key={e.code} className="text-xs text-negative" role="alert" data-testid={`sim-error-${e.code}`}>{errText(e)}</p>)}
                    <Button size="sm" variant="secondary" onClick={matchPrice} data-testid="sim-match"><Wand2 />{t("matchPrice")}</Button>
                  </>
                )}
                {g.title === "groupAllocation" && (
                  <p className={cn("text-xs", errFor("allocation").length ? "text-negative" : "text-fg-subtle")} data-testid="sim-alloc-sum" role={errFor("allocation").length ? "alert" : undefined}>
                    {errFor("allocation").length ? errText(errFor("allocation")[0]) : t("allocationOk")}
                  </p>
                )}
              </fieldset>
            ))}
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-6">
          {!out.ok ? (
            <Card data-testid="sim-invalid"><CardContent className="space-y-2 py-8 text-center"><AlertTriangle className="mx-auto size-6 text-warning" /><p className="font-medium">{t("invalidTitle")}</p><p className="text-sm text-fg-muted">{t("invalidBody", { count: errors.length })}</p></CardContent></Card>
          ) : (
            <Results r={out.result} t={t} n={n} sol={sol} pct={pct} locale={locale} />
          )}
          {out.ok && (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => download(`ozran-simulation-${(form.symbol || "token").toLowerCase()}.csv`, toCsv(out.result), "text/csv")} data-testid="sim-csv"><Download />{t("exportCsv")}</Button>
                <Button variant="secondary" size="sm" onClick={exportJson} loading={exporting} data-testid="sim-json"><FileJson />{t("exportJson")}</Button>
                <Button variant="ghost" size="sm" onClick={() => window.print()}><Printer />{t("print")}</Button>
                {exportError && <p className="text-xs text-negative" role="alert">{exportError}</p>}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

type T = ReturnType<typeof useTranslations>;
function Results({ r, t, n, sol, pct, locale }: { r: SimResult; t: T; n: (v: number, f?: number) => string; sol: (v: number) => string; pct: (v: number) => string; locale: string }) {
  const usd = (v: number) => formatUsd(v, locale, { compact: true });
  return (
    <div className="space-y-6" data-testid="sim-results">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><CardContent><Stat label={t("kpi.price")} value={<span dir="ltr" data-testid="sim-price">{sol(r.priceSol)}</span>} sub={<span dir="ltr">{usd(r.priceSol * r.input.solUsd)}</span>} /></CardContent></Card>
        <Card><CardContent><Stat label={t("kpi.marketCap")} value={<span dir="ltr" data-testid="sim-mcap">{usd(r.marketCapUsd)}</span>} sub={<span dir="ltr">{sol(r.marketCapSol)}</span>} /></CardContent></Card>
        <Card><CardContent><Stat label={t("kpi.fdv")} value={<span dir="ltr" data-testid="sim-fdv">{usd(r.fdvUsd)}</span>} sub={<span dir="ltr">{sol(r.fdvSol)}</span>} /></CardContent></Card>
        <Card><CardContent><Stat label={t("kpi.liquidityRatio")} value={<span dir="ltr" data-testid="sim-liq-ratio">{pct(r.liquidityRatioPct)}</span>} sub={t("kpi.poolValue", { value: sol(r.poolValueSol) })} /></CardContent></Card>
      </div>

      {r.warnings.length > 0 && (
        <Card data-testid="sim-warnings">
          <CardHeader><CardTitle>{t("warningsTitle")}</CardTitle></CardHeader>
          <CardContent><ul className="space-y-2">{r.warnings.map((w) => (
            <li key={w.code} className="flex gap-2 text-sm" data-testid={`sim-warning-${w.code}`}><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" /><span>{t(`warning.${w.code}`, { value: n(Math.abs(w.value)) })}</span></li>
          ))}</ul></CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t("allocationTitle")}</CardTitle><CardDescription>{t("allocationNote", { liq: pct(r.liquidityShareOfSupplyPct), insiders: pct(r.insiderPct) })}</CardDescription></CardHeader>
          <CardContent><AllocationDonut data={r.allocation.filter((a) => a.pct > 0).map((a) => ({ label: t(`alloc.${a.key}`), value: a.pct }))} format="pct" /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t("pathTitle")}</CardTitle><CardDescription>{t("pathNote")}</CardDescription></CardHeader>
          <CardContent>
            <MultiLine series={r.scenarios.map((s) => ({ label: t(`scenario.${s.id}`), values: s.path.map((p) => (p.priceSol / r.priceSol - 1) * 100) }))}
              format={(v) => `${v >= 0 ? "+" : ""}${formatNumber(v, locale, { maxFrac: 1 })}%`} xLabel={(i) => t("round", { n: i })} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>{t("compareTitle")}</CardTitle><CardDescription>{t("compareNote")}</CardDescription></CardHeader>
        <CardContent className="overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" tabIndex={0}>
          <table className="w-full min-w-[520px] text-sm" data-testid="sim-compare">
            <thead><tr className="border-b border-border text-xs text-fg-subtle"><th className="py-2 text-start font-medium">{t("metric")}</th>{r.scenarios.map((s) => <th key={s.id} className="py-2 text-end font-medium">{t(`scenario.${s.id}`)}</th>)}</tr></thead>
            <tbody className="tabular">
              {([
                ["cmp.buy", (s) => sol(s.buySol)], ["cmp.sell", (s) => sol(s.sellSol)],
                ["cmp.final", (s) => sol(s.finalPriceSol)], ["cmp.change", (s) => <span className={s.changePct >= 0 ? "text-positive" : "text-negative"}>{s.changePct >= 0 ? "+" : ""}{pct(s.changePct)}</span>],
                ["cmp.drawdown", (s) => pct(s.maxDrawdownPct)], ["cmp.poolEnd", (s) => sol(s.poolSolEnd)], ["cmp.mcapEnd", (s) => usd(s.marketCapEndSol * r.input.solUsd)],
              ] as [string, (s: SimResult["scenarios"][number]) => React.ReactNode][]).map(([k, f]) => (
                <tr key={k} className="border-b border-border/60 last:border-0"><td className="py-2 text-fg-muted">{t(k)}</td>{r.scenarios.map((s) => <td key={s.id} className="py-2 text-end" dir="ltr" data-testid={`sim-${s.id}-${k.split(".")[1]}`}>{f(s)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t("impactTitle")}</CardTitle><CardDescription>{t("impactNote", { fee: pct(r.input.feeBps / 100) })}</CardDescription></CardHeader>
          <CardContent className="overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" tabIndex={0}>
            <table className="w-full min-w-[360px] text-sm" data-testid="sim-impact">
              <thead><tr className="border-b border-border text-xs text-fg-subtle"><th className="py-2 text-start font-medium">{t("trade")}</th><th className="py-2 text-end font-medium">{t("priceImpact")}</th><th className="py-2 text-end font-medium">{t("slippage")}</th></tr></thead>
              <tbody className="tabular">{r.impact.map((i) => (
                <tr key={`${i.side}${i.amount}`} className="border-b border-border/60 last:border-0">
                  <td className="py-1.5"><Badge tone={i.side === "buy" ? "positive" : "negative"} className="me-2">{t(i.side)}</Badge><span dir="ltr">{i.side === "buy" ? sol(i.amount) : `${n(i.amount)} (${pct((i.amount / r.input.totalSupply) * 100)})`}</span></td>
                  <td className="py-1.5 text-end" dir="ltr">{pct(i.priceImpactPct)}</td><td className="py-1.5 text-end" dir="ltr">{pct(i.slippagePct)}</td>
                </tr>
              ))}</tbody>
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t("depletionTitle")}</CardTitle><CardDescription>{t("depletionNote")}</CardDescription></CardHeader>
          <CardContent className="overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" tabIndex={0}>
            <table className="w-full min-w-[360px] text-sm" data-testid="sim-depletion">
              <thead><tr className="border-b border-border text-xs text-fg-subtle"><th className="py-2 text-start font-medium">{t("drain")}</th><th className="py-2 text-end font-medium">{t("tokensNeeded")}</th><th className="py-2 text-end font-medium">{t("insidersCan")}</th></tr></thead>
              <tbody className="tabular">{r.depletion.map((d) => (
                <tr key={d.drainPct} className="border-b border-border/60 last:border-0">
                  <td className="py-1.5" dir="ltr">{pct(d.drainPct)}</td><td className="py-1.5 text-end" dir="ltr">{n(d.tokens)} ({pct(d.supplyPct)})</td>
                  <td className={cn("py-1.5 text-end", d.insidersCan ? "text-negative" : "text-fg-muted")}>{d.insidersCan ? t("yes") : t("no")}</td>
                </tr>
              ))}</tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>{t("vestingTitle")}</CardTitle><CardDescription>{t("vestingNote", { months: formatNumber(r.input.vestingMonths, locale) })}</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <MultiLine series={[{ label: t("circulating"), values: r.vesting.map((v) => v.circulatingPct) }, { label: t("alloc.creator"), values: r.vesting.map((v) => (v.creator / r.input.totalSupply) * 100) }, { label: t("alloc.team"), values: r.vesting.map((v) => (v.team / r.input.totalSupply) * 100) }]}
            height={160} format={(v) => `${formatNumber(v, locale, { maxFrac: 1 })}%`} xLabel={(i) => t("month", { n: r.vesting[i]?.month ?? 0 })} />
          <div className="overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" tabIndex={0}>
            <table className="w-full min-w-[420px] text-xs" data-testid="sim-vesting">
              <thead><tr className="border-b border-border text-fg-subtle"><th className="py-1.5 text-start font-medium">{t("monthCol")}</th><th className="py-1.5 text-end font-medium">{t("alloc.creator")}</th><th className="py-1.5 text-end font-medium">{t("alloc.team")}</th><th className="py-1.5 text-end font-medium">{t("circulating")}</th></tr></thead>
              <tbody className="tabular">{r.vesting.filter((_, i, a) => a.length <= 13 || i % Math.ceil(a.length / 12) === 0 || i === a.length - 1).map((v) => (
                <tr key={v.month} className="border-b border-border/60 last:border-0"><td className="py-1.5" dir="ltr">{v.month}</td><td className="py-1.5 text-end" dir="ltr">{n(v.creator)}</td><td className="py-1.5 text-end" dir="ltr">{n(v.team)}</td><td className="py-1.5 text-end" dir="ltr">{pct(v.circulatingPct)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      <p className="text-xs leading-relaxed text-fg-subtle">{t("modelNote")}</p>
    </div>
  );
}
