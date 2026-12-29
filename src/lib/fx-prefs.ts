/**
 * Visual-effects preferences (neon background, 3D depth) and their colour palettes. Framework-free so the
 * preferences provider, the WebGL components and the unit tests share one definition.
 *
 * Everything here is device-local and cosmetic: it is stored with the other interface preferences in localStorage
 * and never sent to the server.
 */

export const FX_SCENES = ["aurora", "grid", "particles"] as const;
export type FxScene = (typeof FX_SCENES)[number];

export const FX_PALETTES = ["auto", "cyber", "aurora", "sunset", "ice"] as const;
export type FxPalette = (typeof FX_PALETTES)[number];

export const FX_QUALITIES = ["auto", "low", "high"] as const;
export type FxQuality = (typeof FX_QUALITIES)[number];

export type FxPrefs = {
  /** The moving neon background. */
  fx: boolean;
  fxScene: FxScene;
  /** 0–100: how bright the background is. */
  fxIntensity: number;
  /** 0–100: how fast it moves (0 = still). */
  fxSpeed: number;
  /** "auto" follows the visual style's own accent colours. */
  fxPalette: FxPalette;
  /** The background bends toward the mouse or finger. */
  fxPointer: boolean;
  /** Cards and panels tilt in 3D under the mouse. */
  tilt3d: boolean;
  /** auto picks resolution and frame rate for the device; low saves battery; high is sharpest. */
  fxQuality: FxQuality;
  /**
   * Keep the background and the hero core moving even when the device asks for reduced motion. Off by default, so
   * the device setting wins unless the user turns this on by hand (Settings shows it only on such a device).
   */
  fxForceMotion: boolean;
};

export const DEFAULT_FX: FxPrefs = {
  fx: true, fxScene: "aurora", fxIntensity: 70, fxSpeed: 50, fxPalette: "auto", fxPointer: true, tilt3d: true, fxQuality: "auto",
  fxForceMotion: false,
};

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/** A number in 0–100, rounded; anything else falls back. */
export function clampPercent(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** Turns whatever was stored (old versions, hand edits) into valid effect preferences. */
export function sanitizeFx(saved: Partial<Record<keyof FxPrefs, unknown>> | null | undefined): FxPrefs {
  const s = saved ?? {};
  return {
    fx: typeof s.fx === "boolean" ? s.fx : DEFAULT_FX.fx,
    fxScene: pick(s.fxScene, FX_SCENES, DEFAULT_FX.fxScene),
    fxIntensity: clampPercent(s.fxIntensity, DEFAULT_FX.fxIntensity),
    fxSpeed: clampPercent(s.fxSpeed, DEFAULT_FX.fxSpeed),
    fxPalette: pick(s.fxPalette, FX_PALETTES, DEFAULT_FX.fxPalette),
    fxPointer: typeof s.fxPointer === "boolean" ? s.fxPointer : DEFAULT_FX.fxPointer,
    tilt3d: typeof s.tilt3d === "boolean" ? s.tilt3d : DEFAULT_FX.tilt3d,
    fxQuality: pick(s.fxQuality, FX_QUALITIES, DEFAULT_FX.fxQuality),
    fxForceMotion: typeof s.fxForceMotion === "boolean" ? s.fxForceMotion : DEFAULT_FX.fxForceMotion,
  };
}

export type Rgb = [number, number, number];

/** Three neon colours per palette (0–1 floats), in the order: main, second, highlight. */
export const PALETTE_COLORS: Record<Exclude<FxPalette, "auto">, [Rgb, Rgb, Rgb]> = {
  cyber: [hexToRgb("#22e3ff")!, hexToRgb("#8b5cff")!, hexToRgb("#ff3dd8")!],
  aurora: [hexToRgb("#2bffb1")!, hexToRgb("#3a8bff")!, hexToRgb("#b45cff")!],
  sunset: [hexToRgb("#ff9a3d")!, hexToRgb("#ff3d7f")!, hexToRgb("#ffd23f")!],
  ice: [hexToRgb("#8fd8ff")!, hexToRgb("#4f7bff")!, hexToRgb("#e8f4ff")!],
};

/** "#22e3ff" or "#2ef" to [r, g, b] in 0–1; null for anything else. */
export function hexToRgb(input: string): Rgb | null {
  const s = input.trim();
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
}

/**
 * The background colours to draw. "auto" uses the style's CSS colours (accent, metal middle, signal) when they are
 * plain hex values, and the cyber palette otherwise.
 */
export function resolvePalette(palette: FxPalette, css: { accent?: string; metal?: string; signal?: string }): [Rgb, Rgb, Rgb] {
  if (palette !== "auto") return PALETTE_COLORS[palette];
  const a = css.accent ? hexToRgb(css.accent) : null;
  const m = css.metal ? hexToRgb(css.metal) : null;
  const s = css.signal ? hexToRgb(css.signal) : null;
  if (!a || !m || !s) return PALETTE_COLORS.cyber;
  return [a, m, s];
}

/** Render settings for a quality level: canvas scale (of CSS pixels) and the frame-rate cap. */
export function qualitySettings(q: FxQuality, env: { dpr: number; coarse: boolean; cores: number }): { scale: number; fps: number } {
  if (q === "low") return { scale: 0.33, fps: 24 };
  if (q === "high") return { scale: Math.min(env.dpr, 1.5) * 0.75, fps: 60 };
  // auto: phones and small machines get a lighter setting.
  const weak = env.coarse || env.cores <= 4;
  return weak ? { scale: 0.4, fps: 30 } : { scale: 0.55, fps: 45 };
}

/**
 * Render settings for the hero's ray-marched core, the most expensive shader. On a desktop it is small next to the
 * screen, so it gets a sharper canvas than the background. On a phone it spills past the screen edges and the GPU is
 * weak, so it uses the background's resolution and fewer ray-march steps.
 */
export function coreSettings(q: FxQuality, env: { dpr: number; coarse: boolean; cores: number }): { scale: number; fps: number; steps: number } {
  const base = qualitySettings(q, env);
  if (q === "auto" && env.coarse) return { scale: base.scale, fps: base.fps, steps: 40 };
  return { scale: Math.min(1.5, base.scale * 1.7), fps: base.fps, steps: 64 };
}

/** Whether the shaders animate: the site's motion setting, the device's reduced-motion flag (unless overridden), speed. */
export function shouldAnimate(p: { motion: string; fxSpeed: number; fxForceMotion: boolean }, osReduced: boolean): boolean {
  return p.motion !== "off" && p.fxSpeed > 0 && (!osReduced || p.fxForceMotion);
}

/**
 * Whether the rest of the site holds still (CSS animations, scroll reveal, tilt, number rolls): the Animations
 * setting is "off", or the device asks for reduced motion and "Keep moving" (fxForceMotion) is off.
 */
export function motionReduced(motion: string | undefined, forceMotion: boolean, osReduced: boolean): boolean {
  return motion === "off" || (osReduced && !forceMotion);
}

/** Time multiplier for the shaders: 50 is normal speed, 0 is still, 100 is double. */
export const speedFactor = (speed: number) => clampPercent(speed, DEFAULT_FX.fxSpeed) / 50;

/**
 * 3D tilt for a pointer at (x, y) inside a card of size w × h, in degrees: the side under the mouse dips away.
 * At most 6° left/right and 5° up/down, less on big cards. `angle` is the size of the combined rotation.
 */
export function tiltFor(x: number, y: number, w: number, h: number): { ax: number; ay: number; angle: number } {
  const damp = Math.min(1, Math.max(0.45, 380 / Math.max(w, h, 1)));
  const cx = Math.min(1, Math.max(0, x / Math.max(w, 1)));
  const cy = Math.min(1, Math.max(0, y / Math.max(h, 1)));
  const ay = (cx - 0.5) * 2 * 6 * damp; // rotate around Y (left/right)
  const ax = -(cy - 0.5) * 2 * 5 * damp; // rotate around X (up/down)
  return { ax, ay, angle: Math.hypot(ax, ay) };
}
