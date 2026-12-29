"use client";
import { plainDecimal } from "@/lib/number-input";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { PRESET_BPS, parsePercent, presetAmount } from "@/lib/trade/amount-presets";
import { fromBaseUnits, cn } from "@/lib/utils";

/**
 * Quick amount buttons for a buy or sell form: 10, 25, 50, 75% and MAX (100% of what can be spent), plus a custom
 * percentage. SOL keeps a fee reserve; `extraBps` reserves room for a fee paid on top of the amount.
 */
export function AmountPresets({ balance, decimals, isSol, extraBps, onPick, testId = "presets", disabled }: {
  balance: bigint | null; decimals: number; isSol: boolean; extraBps?: number; onPick: (amount: string) => void; testId?: string; disabled?: boolean;
}) {
  const t = useTranslations("trade");
  const [custom, setCustom] = useState("");
  const [active, setActive] = useState<number | null>(null);
  const off = disabled || balance == null || balance <= 0n;
  const pick = (bps: number) => {
    if (balance == null) return;
    setActive(bps);
    const a = presetAmount(balance, bps, { isSol, extraBps });
    onPick(a > 0n ? fromBaseUnits(a, decimals) : "0");
  };
  const customBps = parsePercent(custom);
  return (
    <div className="mt-3 space-y-2" data-testid={testId}>
      <div className="grid grid-cols-5 gap-1.5">
        {PRESET_BPS.map((b) => (
          <button key={b} type="button" disabled={off} onClick={() => pick(b)} aria-label={t("presetAria", { pct: b / 100 })}
            className={cn("rounded-lg border px-1 py-1.5 text-xs font-medium tabular transition-colors disabled:opacity-40",
              active === b ? "border-accent bg-accent/10 text-accent" : "border-border text-fg-muted hover:border-border-strong hover:text-fg")}
            data-testid={`${testId}-${b / 100}`}>
            {b === 10_000 ? t("max") : `${b / 100}%`}
          </button>
        ))}
      </div>
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (customBps) pick(customBps); }}>
        <label className="text-[11px] text-fg-subtle" htmlFor={`${testId}-custom`}>{t("customPct")}</label>
        <input id={`${testId}-custom`} inputMode="decimal" value={custom} disabled={off} onChange={(e) => setCustom(plainDecimal(e.target.value).replace(/[^\d.]/g, "").slice(0, 6))}
          className="h-7 w-16 rounded-md border border-border bg-transparent px-2 text-xs tabular" placeholder="%" data-testid={`${testId}-custom`} aria-invalid={custom !== "" && customBps == null} />
        <button type="submit" disabled={off || customBps == null} className="rounded-md px-2 py-1 text-[11px] text-accent hover:bg-surface-3 disabled:opacity-40" data-testid={`${testId}-apply`}>{t("applyPct")}</button>
        {isSol && <span className="ms-auto text-[10px] text-fg-subtle">{t("reserveNote")}</span>}
      </form>
    </div>
  );
}
