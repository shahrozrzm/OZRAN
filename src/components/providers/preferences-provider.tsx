"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { MotionConfig } from "motion/react";

type Prefs = { reduceMotion: boolean; density: "comfortable" | "compact" };
type Ctx = Prefs & { setPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void };
const PrefContext = createContext<Ctx | null>(null);
const KEY = "ozran.prefs";

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>({ reduceMotion: false, density: "comfortable" });

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount to avoid an SSR mismatch
      setPrefs((p) => ({ ...p, ...saved }));
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(prefs.reduceMotion);
    document.documentElement.dataset.density = prefs.density;
  }, [prefs]);

  const setPref = useCallback<Ctx["setPref"]>((k, v) => {
    setPrefs((p) => {
      const next = { ...p, [k]: v };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return (
    <PrefContext.Provider value={{ ...prefs, setPref }}>
      <MotionConfig reducedMotion={prefs.reduceMotion ? "always" : "user"}>{children}</MotionConfig>
    </PrefContext.Provider>
  );
}

export function usePreferences() {
  const c = useContext(PrefContext);
  if (!c) throw new Error("usePreferences must be used inside PreferencesProvider");
  return c;
}
