"use client";
import { deviceStore } from "@/lib/client/device-store";
import { CHART_MODES, DEFAULT_TIMEFRAMES, type ChartMode } from "@/lib/chart-prefs";
import { CURRENCIES, type Currency } from "@/lib/currencies";
import type { Timeframe } from "@/lib/market/types";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { MotionConfig } from "motion/react";
import { DEFAULT_FX, sanitizeFx, type FxPrefs } from "@/lib/fx-prefs";

export const STYLES = ["quantum", "glass", "luxury", "cyber", "minimal"] as const;
export type VisualStyle = (typeof STYLES)[number];

/** Device-local interface preferences (kept in localStorage; nothing here is sensitive). */
export type Prefs = FxPrefs & {
  /** Visual style: quantum (neon and 3D, default), glass (liquid glass), luxury (gold), cyber (terminal neon), minimal (monochrome). */
  style: VisualStyle;
  reduceMotion: boolean;
  /** full = all animations; subtle = fades only, no movement; off = no animation at all. */
  motion: "full" | "subtle" | "off";
  density: "comfortable" | "compact";
  fontScale: "sm" | "md" | "lg";
  /** "auto" uses the style's own accent. */
  accent: "auto" | "gold" | "blue" | "emerald" | "violet";
  /** Blur balances and portfolio values on screen (shoulder-surfing privacy). */
  hideBalances: boolean;
  toastPosition: "bottom" | "top";
  /** How often live data refreshes: fast, normal, saver (3× slower), paused (manual only). */
  refreshRate: "fast" | "normal" | "saver" | "paused";
  /** Short vibration on confirmed transactions (phones that support it). */
  haptics: boolean;
  /** First timeframe and drawing of every price chart. */
  chartTimeframe: Timeframe;
  chartMode: ChartMode;
  /** Currency for market prices and values. Amounts that are paid or signed are never converted. */
  currency: Currency;
};
export const DEFAULT_PREFS: Prefs = {
  ...DEFAULT_FX,
  style: "quantum", reduceMotion: false, motion: "full", density: "comfortable", fontScale: "md", accent: "auto",
  hideBalances: false, toastPosition: "bottom", refreshRate: "normal", haptics: true,
  chartTimeframe: "1h", chartMode: "candles", currency: "USD",
};
type Ctx = Prefs & { setPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void; resetPrefs: () => void };
const PrefContext = createContext<Ctx | null>(null);
export const PREFS_KEY = "ozran.prefs";
/** Set once the one-time move from the old default style (glass) to quantum has run; see prefs-boot.ts. */
export const QUANTUM_FLAG = "ozran.quantum";

export function readStoredPrefs(): Prefs {
  try {
    const saved = JSON.parse(deviceStore.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    const p = { ...DEFAULT_PREFS, ...saved };
    // Older saves only had reduceMotion.
    if (saved.motion == null && saved.reduceMotion) p.motion = "off";
    // Before styles existed, "gold" was simply the default accent.
    if (saved.style == null && saved.accent === "gold") p.accent = "auto";
    // One-time move to the new default style (the boot script does the same before first paint).
    if (!deviceStore.getItem(QUANTUM_FLAG)) {
      if (p.style === "glass") p.style = "quantum";
      deviceStore.setItem(QUANTUM_FLAG, "1");
      if (saved.style != null) deviceStore.setItem(PREFS_KEY, JSON.stringify({ ...saved, style: p.style }));
    }
    if (!(STYLES as readonly string[]).includes(p.style)) p.style = DEFAULT_PREFS.style;
    if (!DEFAULT_TIMEFRAMES.includes(p.chartTimeframe)) p.chartTimeframe = DEFAULT_PREFS.chartTimeframe;
    if (!(CHART_MODES as readonly string[]).includes(p.chartMode)) p.chartMode = DEFAULT_PREFS.chartMode;
    if (!(CURRENCIES as readonly string[]).includes(p.currency)) p.currency = DEFAULT_PREFS.currency;
    return { ...p, ...sanitizeFx(saved) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount to avoid an SSR mismatch
    setPrefs(readStoredPrefs());
    setHydrated(true); // always a change, so the effect below runs once the saved preferences are in
  }, []);

  useEffect(() => {
    // Until the saved preferences are loaded, `prefs` holds the defaults. The boot script has already put the saved
    // values on <html>; writing the defaults over them would flash the wrong state for a frame (for example, a device
    // that asks for reduced motion would briefly stop every animation of a user who turned on "Keep moving").
    if (!hydrated) return;
    const d = document.documentElement.dataset;
    d.reduceMotion = String(prefs.motion === "off");
    d.motion = prefs.motion;
    d.density = prefs.density;
    d.fontScale = prefs.fontScale;
    d.style = prefs.style;
    d.accent = prefs.accent;
    d.hideBalances = String(prefs.hideBalances);
    d.fx = prefs.fx ? "on" : "off";
    d.tilt = prefs.tilt3d ? "on" : "off";
    d.forceMotion = prefs.fxForceMotion ? "on" : "off";
    // Browser chrome (mobile address bar, PWA title bar) follows the active theme's background.
    const sync = () => {
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
      if (!bg) return;
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", bg));
    };
    sync();
    const o = new MutationObserver(sync);
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => o.disconnect();
  }, [prefs, hydrated]);

  const setPref = useCallback<Ctx["setPref"]>((k, v) => {
    setPrefs((p) => {
      const next = { ...p, [k]: v };
      if (k === "motion") next.reduceMotion = v === "off";
      if (k === "reduceMotion") next.motion = v ? "off" : "full";
      deviceStore.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const resetPrefs = useCallback(() => { deviceStore.removeItem(PREFS_KEY); setPrefs(DEFAULT_PREFS); }, []);

  return (
    <PrefContext.Provider value={{ ...prefs, setPref, resetPrefs }}>
      {/* "user" follows the device's reduced-motion flag; "Keep moving" (fxForceMotion) overrides it with "never". */}
      <MotionConfig reducedMotion={prefs.motion !== "full" ? "always" : prefs.fxForceMotion ? "never" : "user"}>{children}</MotionConfig>
    </PrefContext.Provider>
  );
}

export function usePreferences() {
  const c = useContext(PrefContext);
  if (!c) throw new Error("usePreferences must be used inside PreferencesProvider");
  return c;
}

/** Like usePreferences, but safe outside the provider (returns defaults). */
export function usePrefsOptional(): Prefs {
  return useContext(PrefContext) ?? DEFAULT_PREFS;
}

const RATE: Record<Prefs["refreshRate"], number> = { fast: 0.5, normal: 1, saver: 3, paused: 0 };
/** Scale a polling interval by the user's refresh-rate preference; 0 means "do not poll". */
export function scaleRefresh(ms: number | undefined, rate: Prefs["refreshRate"]): number {
  if (!ms) return 0;
  const f = RATE[rate];
  return f === 0 ? 0 : Math.max(5_000, Math.round(ms * f));
}

/** Brief vibration after a confirmed transaction, if the user allows it and the device supports it. */
export function haptic(pattern: number | number[] = 18) {
  try {
    if (typeof navigator === "undefined" || !("vibrate" in navigator)) return;
    if (!readStoredPrefs().haptics) return;
    navigator.vibrate(pattern);
  } catch {}
}

