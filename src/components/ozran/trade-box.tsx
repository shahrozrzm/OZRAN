"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { partMissing } from "@/components/ui/part-missing";
import { useTranslations } from "next-intl";
import { ArrowDown, CheckCircle2, Circle, HelpCircle, Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { LazyWalletButton } from "@/components/shell/lazy-wallet";
import { LogoMark } from "@/components/brand/logo";
import { OZRN_CHECKS, PRE_LAUNCH_CHECKS, pumpShown, type OzrnState } from "@/lib/ozrn";
import { PumpButton } from "./pump";
import { cn } from "@/lib/utils";

// Only loaded once trading is open: the pre-launch page needs none of the swap and wallet code.
const HubSwap = dynamic(() => import("./hub-swap").then((m) => m.HubSwap).catch(partMissing), { ssr: false, loading: () => <Skeleton className="h-96" /> });

type Props = { mint: string | null; state: OzrnState | null; error: Error | null; onRetry: () => void };

/** Buy/Sell for $OZRN. It opens only when the server reports every launch check as passed; anything else keeps it locked. */
export function HubTrade({ mint, state, error, onRetry }: Props) {
  const oc = state?.onChain;
  if (mint && error && !state) return <ErrorState message={error.message} onRetry={onRetry} />;
  if (mint && !state) return <Skeleton className="h-96" />;
  if (mint && state?.tradingOpen && state.mint === mint && oc) {
    return <div data-testid="hub-trade-open"><HubSwap fixed={{ mint, symbol: "OZRN", name: "OZRAN", decimals: oc.decimals, icon: null, verified: true }} /></div>;
  }
  return <LockedTrade mint={mint} pump={pumpShown(mint, state?.pump)} />;
}

function LockedTrade({ mint, pump }: { mint: string | null; pump: OzrnState["pump"] }) {
  const launched = !!mint;
  const t = useTranslations("ozrn");
  const tt = useTranslations("trade");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const row = (label: string, symbol: string) => (
    <div className="rounded-2xl border border-border bg-surface-2/50 p-4">
      <p className="text-xs text-fg-muted">{label}</p>
      <div className="mt-2 flex items-center justify-between gap-3">
        <input disabled value="" readOnly placeholder="—" aria-label={label} className="min-w-0 flex-1 bg-transparent text-2xl font-medium text-fg-muted outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed" />
        <span className="flex shrink-0 items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium" dir="ltr">{symbol === "OZRN" && <LogoMark className="size-5" />}{symbol}</span>
      </div>
    </div>
  );
  return (
    <Card className="flex h-full flex-col p-5" data-testid="hub-trade-locked">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-lg font-semibold">{t("tradeTitle")}</h3>
        <Badge tone="warning"><Lock /> {launched ? t("tradeLocked") : t("comingSoon")}</Badge>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-border p-1" role="group" aria-label={t("tradeTitle")}>
        {(["buy", "sell"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={cn("rounded-lg py-2.5 text-sm font-semibold", side === s ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>{tt(s === "buy" ? "buyTab" : "sellTab")}</button>
        ))}
      </div>
      <div className="mt-3 space-y-2">
        {row(tt("youPay"), side === "buy" ? "SOL" : "OZRN")}
        <div className="flex justify-center"><ArrowDown className="size-4 text-fg-subtle" aria-hidden /></div>
        {row(tt("youReceive"), side === "buy" ? "OZRN" : "SOL")}
      </div>
      <p className="mt-4 text-sm leading-relaxed text-fg-muted" id="hub-trade-why">{launched ? t("tradeLockedWhy") : t("tradePre")}</p>
      <div className="mt-auto space-y-3 pt-5">
        <Button variant="metal" size="lg" className="w-full" disabled aria-describedby="hub-trade-why" data-testid="hub-trade-button"><Lock /> {side === "buy" ? t("buyDisabled") : t("sellDisabled")}</Button>
        {mint && pump !== null ? <PumpButton mint={mint} className="w-full" /> : <LazyWalletButton fullWidth className="h-12 rounded-xl text-[15px]" />}
      </div>
    </Card>
  );
}

/** The conditions for opening trading, with their live result. Unknown counts as not passed. */
export function HubLaunchChecks({ state }: { state: OzrnState | null }) {
  const t = useTranslations("ozrn");
  const checks = state?.checks ?? PRE_LAUNCH_CHECKS;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="hub-checks">
      {OZRN_CHECKS.map((c) => {
        const v = checks[c];
        const Icon = v ? CheckCircle2 : v === null ? HelpCircle : Circle;
        return (
          <li key={c} className="card flex gap-3 p-4" data-check={c} data-passed={String(v)}>
            <Icon className={cn("mt-0.5 size-5 shrink-0", v ? "text-positive" : "text-fg-subtle")} aria-hidden />
            <div><p className="text-sm font-medium">{t(`checks.${c}`)}</p><p className="mt-0.5 text-xs text-fg-muted">{v ? t("checkYes") : v === null ? t("checkUnknown") : t("checkNo")}</p></div>
          </li>
        );
      })}
    </ul>
  );
}
