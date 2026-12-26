/**
 * The home page's city: which stop of the flight a scroll position belongs to, the look of each stop, and the rule
 * that lowers the drawing detail on a slow device. No DOM and no WebGL here, so the unit tests can use it.
 */
export type Vec3 = [number, number, number];

export type Stop = {
  /** Sky, ground and haze colour. The section's CSS background uses the same value while the scene loads. */
  sky: string;
  target: Vec3;
  /** Camera around the target: angle, height angle (radians) and distance. */
  yaw: number;
  pitch: number;
  distance: number;
  sun: Vec3;
  light: Vec3;
  /** 0 by day, 1 at night (lit windows, glowing candles, white text). */
  night: number;
};

/** Opening square, token works, launch site, market, vault: morning to night and into the next morning. */
export const STOPS: readonly Stop[] = [
  { sky: "#ffc7a0", target: [0, 2.5, 0], yaw: 0.5, pitch: 0.3, distance: 11.5, sun: [0.75, 0.55, 0.5], light: [0.62, 0.44, 0.3], night: 0 },
  { sky: "#8ed6ff", target: [17, 1.9, 0.4], yaw: -0.42, pitch: 0.34, distance: 10.5, sun: [0.35, 0.85, 0.5], light: [0.6, 0.56, 0.46], night: 0 },
  { sky: "#ff8a5c", target: [34, 3, -0.4], yaw: 0.5, pitch: 0.13, distance: 12.5, sun: [-0.85, 0.4, 0.55], light: [0.7, 0.36, 0.2], night: 0.25 },
  { sky: "#141b4d", target: [51, 2.5, -0.6], yaw: -0.38, pitch: 0.22, distance: 12, sun: [-0.4, 0.7, 0.6], light: [0.16, 0.2, 0.42], night: 1 },
  { sky: "#ffd66e", target: [68, 2.8, -0.5], yaw: 0.42, pitch: 0.24, distance: 12.5, sun: [0.6, 0.62, 0.6], light: [0.58, 0.46, 0.26], night: 0 },
];
export const LAST_STOP = STOPS.length - 1;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const mix3 = (a: readonly number[], b: readonly number[], k: number): Vec3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
export const smoothstep = (lo: number, hi: number, x: number) => { const k = clamp((x - lo) / (hi - lo), 0, 1); return k * k * (3 - 2 * k); };
export const rgb = (hex: string): Vec3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Vec3;

/**
 * Where the story is, from 0 (opening) to LAST_STOP. `keys` are the scroll positions at which each chapter's text sits
 * at the bottom of the screen. The scene rests for a moment at every stop.
 */
export function storyPosition(scroll: number, keys: readonly number[]): number {
  let i = 0;
  while (i < keys.length - 1 && scroll >= keys[i + 1]) i++;
  if (i >= keys.length - 1) return Math.max(0, keys.length - 1);
  return i + smoothstep(0.12, 0.88, (scroll - keys[i]) / Math.max(1, keys[i + 1] - keys[i]));
}

/** Colour of the text over the scene at a story position: dark by day, white at night. */
export const toneAt = (position: number): "day" | "night" => (position > 2.45 && position < 3.55 ? "night" : "day");

/** The sky at a story position. From sunset to night it passes through pink instead of brown. */
export function skyAt(position: number): Vec3 {
  const i = Math.min(LAST_STOP - 1, Math.floor(position));
  const e = flightProgress(i, position - i);
  const sky = mix3(rgb(STOPS[i].sky), rgb(STOPS[i + 1].sky), e);
  return i === 2 ? mix3(sky, rgb("#e2487f"), Math.sin(e * Math.PI) * 0.6) : sky;
}

/** Camera progress between two stops. It waits at the launch site until the rocket is up. */
export const flightProgress = (stop: number, k: number) => (stop === 2 ? smoothstep(0.36, 1, k) : k * k * (3 - 2 * k));

/** Opacity of chapter `i`'s text: full at its stop, gone before the next one arrives. */
export const textOpacity = (position: number, i: number) => clamp(1.35 - Math.abs(position - i) * 3, 0, 1);

/**
 * Watches how long frames take and lowers the drawing scale until they are smooth. A device that is far too slow
 * even then gets the light version ("light"), which is plain CSS.
 */
export class SpeedKeeper {
  scale = 1;
  private sum = 0;
  private count = 0;
  private skip = true;
  private previous = 0;
  private before = 0;
  private settled = false;
  private strikes = 0;
  constructor(private readonly min = 0.42) {}

  /** After a pause (hidden tab, scrolled away) the first measurement would be wrong. */
  restart() { this.sum = this.count = 0; this.skip = true; }

  sample(seconds: number): "ok" | "lower" | "light" {
    this.sum += seconds;
    this.count++;
    if (this.count < 30 && (this.sum < 0.9 || this.count < 3)) return "ok";
    const ms = (this.sum / this.count) * 1000;
    this.sum = this.count = 0;
    if (this.skip) { this.skip = false; return "ok"; }
    if (ms <= 24) return "ok";
    if (ms > 220) return "light";
    if (ms < 45) {
      if (this.settled) return "ok";
      // Fewer pixels did not help: the device itself runs at 30 frames a second. Give the sharpness back.
      if (this.before && ms > this.previous * 0.92) { this.settled = true; this.scale = this.before; return "ok"; }
    }
    this.previous = ms;
    this.before = this.scale;
    if (this.scale > this.min) { this.scale = Math.max(this.min, this.scale * (ms > 60 ? 0.5 : 0.72)); return "lower"; }
    return ms > 45 && ++this.strikes > 1 ? "light" : "ok";
  }
}

/** "BUILD. LAUNCH. ANALYZE. MANAGE." as four words, each with its full stop, in every language the site has. */
export const headlineWords = (headline: string) => headline.split(/(?<=[.。])\s*/).filter(Boolean);
