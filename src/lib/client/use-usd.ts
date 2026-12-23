"use client";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useLocale } from "next-intl";
import { usePrefsOptional } from "@/components/providers/preferences-provider";
import type { FxRates } from "@/lib/currencies";
import { formatMoney } from "@/lib/utils";
import { api } from "./api";

// One request for the whole page, however many prices are on it, and only for people who chose another currency.
let rates: FxRates | null = null;
let loading = false;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
function loadRates() {
  if (rates || loading) return;
  loading = true;
  api<FxRates>("/api/market/fx").then((r) => { rates = r; for (const l of listeners) l(); }).catch(() => {}).finally(() => { loading = false; });
}

/** Formats a US dollar market value in the chosen currency. Without a rate it stays in dollars: a real figure beats a guessed one. */
export function useUsd() {
  const locale = useLocale();
  const { currency } = usePrefsOptional();
  const fx = useSyncExternalStore(subscribe, () => rates, () => null);
  useEffect(() => { if (currency !== "USD") loadRates(); }, [currency]);
  const rate = currency === "USD" ? undefined : fx?.rates[currency];
  return useCallback((v: number | null | undefined, opts: { compact?: boolean } = {}) =>
    (rate && v != null ? formatMoney(v * rate, currency, locale, opts) : formatMoney(v, "USD", locale, opts)), [rate, currency, locale]);
}
