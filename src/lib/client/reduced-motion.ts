"use client";
/**
 * One answer to "should this animation hold still?" for code outside CSS. The device's reduced-motion flag is
 * respected by default; "Keep moving" (Settings → Visual effects, fxForceMotion) lifts it for the whole site.
 * CSS does the same through html[data-force-motion="on"] (set by the boot script and PreferencesProvider).
 */
import { useReducedMotion } from "motion/react";
import { usePrefsOptional } from "@/components/providers/preferences-provider";
import { motionReduced } from "@/lib/fx-prefs";

const REDUCED = "(prefers-reduced-motion: reduce)";

/** For event handlers and effects: reads <html> and the device flag at call time. */
export function reducedMotionNow(): boolean {
  const d = document.documentElement.dataset;
  return motionReduced(d.motion, d.forceMotion === "on", window.matchMedia(REDUCED).matches);
}

/**
 * Drop-in for motion's useReducedMotion(): true when the device asks for reduced motion and "Keep moving" is off.
 * Like the hook it replaces, it does not look at the site's own Animations setting (MotionConfig handles that).
 */
export function useDeviceReducedMotion(): boolean {
  const device = useReducedMotion();
  const { fxForceMotion } = usePrefsOptional();
  return !!device && !fxForceMotion;
}
