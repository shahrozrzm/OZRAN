"use client";
import { useSyncExternalStore } from "react";

/** Read a CSS custom property from <html> (the active theme). */
export function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

let probe: CanvasRenderingContext2D | null = null;
/** Any CSS colour (hex, rgb(), oklch()...) as rgba() with the given alpha, for canvas libraries that need plain colours. */
export function withAlpha(color: string, alpha: number) {
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return color;
  probe.fillStyle = "#000";
  probe.fillStyle = color;
  const v = String(probe.fillStyle);
  if (v.startsWith("#") && v.length === 7) {
    const n = parseInt(v.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  const m = v.match(/rgba?\(([^)]+)\)/);
  if (m) { const [r, g, b] = m[1].split(",").map((x) => x.trim()); return `rgba(${r},${g},${b},${alpha})`; }
  return color;
}

const ATTRS = ["class", "data-style", "data-accent"];
function subscribe(cb: () => void) {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ATTRS });
  return () => o.disconnect();
}
const snapshot = () => { const h = document.documentElement; return `${h.className}|${h.dataset.style}|${h.dataset.accent}`; };

/** Changes whenever light/dark, the visual style or the accent changes, so canvas charts can redraw with the new colours. */
export function useThemeKey() {
  return useSyncExternalStore(subscribe, snapshot, () => "ssr");
}
