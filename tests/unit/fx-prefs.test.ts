import { describe, expect, it } from "vitest";
import {
  DEFAULT_FX, PALETTE_COLORS, clampPercent, coreSettings, hexToRgb, motionReduced, qualitySettings, resolvePalette, sanitizeFx,
  shouldAnimate, speedFactor, tiltFor,
} from "@/lib/fx-prefs";
import { frameStep } from "@/components/fx/use-shader";
import { PREFS_BOOT_SCRIPT } from "@/lib/prefs-boot";

describe("visual-effects preferences", () => {
  it("fills defaults for an empty or missing save", () => {
    expect(sanitizeFx(undefined)).toEqual(DEFAULT_FX);
    expect(sanitizeFx({})).toEqual(DEFAULT_FX);
    expect(DEFAULT_FX).toMatchObject({ fx: true, fxScene: "aurora", fxPalette: "auto", fxQuality: "auto", tilt3d: true, fxForceMotion: false });
  });

  it("keeps valid values and replaces invalid or hand-edited ones", () => {
    const ok = { fx: false, fxScene: "grid", fxIntensity: 35, fxSpeed: 0, fxPalette: "sunset", fxPointer: false, tilt3d: false, fxQuality: "low", fxForceMotion: true } as const;
    expect(sanitizeFx(ok)).toEqual(ok);
    const bad = sanitizeFx({ fx: "yes", fxScene: "lava", fxIntensity: 900, fxSpeed: -4, fxPalette: "#fff", fxPointer: 1, tilt3d: null, fxQuality: "ultra", fxForceMotion: "yes" });
    expect(bad).toEqual({ ...DEFAULT_FX, fxIntensity: 100, fxSpeed: 0 });
  });

  it("clamps percentages to whole numbers in 0–100 and rejects non-numbers", () => {
    expect(clampPercent(42.6, 50)).toBe(43);
    expect(clampPercent("70", 50)).toBe(70);
    expect(clampPercent(-1, 50)).toBe(0);
    expect(clampPercent(101, 50)).toBe(100);
    for (const v of [NaN, Infinity, "", "abc", null, undefined, {}]) expect(clampPercent(v, 50)).toBe(50);
  });

  it("speed 50 is normal time, 0 is still, 100 is double", () => {
    expect(speedFactor(50)).toBe(1);
    expect(speedFactor(0)).toBe(0);
    expect(speedFactor(100)).toBe(2);
  });
});

describe("palettes", () => {
  it("parses #rgb and #rrggbb only", () => {
    expect(hexToRgb("#ffffff")).toEqual([1, 1, 1]);
    expect(hexToRgb("#000")).toEqual([0, 0, 0]);
    expect(hexToRgb(" #22e3ff ")?.map((v) => Math.round(v * 255))).toEqual([0x22, 0xe3, 0xff]);
    for (const v of ["", "22e3ff", "#12345", "rgb(1 2 3)", "color-mix(in oklab, red, blue)"]) expect(hexToRgb(v)).toBeNull();
  });

  it("auto follows the style's CSS colours and falls back to cyber when they are not plain hex", () => {
    expect(resolvePalette("auto", { accent: "#ff0000", metal: "#00ff00", signal: "#0000ff" })).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    expect(resolvePalette("auto", { accent: "color-mix(in oklab, red 10%, blue)", metal: "#00ff00", signal: "#0000ff" })).toBe(PALETTE_COLORS.cyber);
    expect(resolvePalette("auto", {})).toBe(PALETTE_COLORS.cyber);
    expect(resolvePalette("sunset", { accent: "#ff0000", metal: "#00ff00", signal: "#0000ff" })).toBe(PALETTE_COLORS.sunset);
  });

  it("every named palette has three valid colours", () => {
    for (const c of Object.values(PALETTE_COLORS)) {
      expect(c).toHaveLength(3);
      for (const rgb of c) for (const v of rgb) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("render quality", () => {
  const desktop = { dpr: 2, coarse: false, cores: 8 };
  const phone = { dpr: 3, coarse: true, cores: 8 };
  it("auto is lighter on phones and small machines than on desktops", () => {
    expect(qualitySettings("auto", desktop)).toEqual({ scale: 0.55, fps: 45 });
    expect(qualitySettings("auto", phone)).toEqual({ scale: 0.4, fps: 30 });
    expect(qualitySettings("auto", { dpr: 1, coarse: false, cores: 4 })).toEqual({ scale: 0.4, fps: 30 });
  });
  it("low saves the most; high is capped so a 3× screen does not draw 9× the pixels", () => {
    expect(qualitySettings("low", desktop)).toEqual({ scale: 0.33, fps: 24 });
    expect(qualitySettings("high", phone)).toEqual({ scale: 1.125, fps: 60 });
  });
});

describe("phones: the hero core and when the shaders move", () => {
  const desktop = { dpr: 2, coarse: false, cores: 8 };
  const phone = { dpr: 3, coarse: true, cores: 8 };
  it("on auto, a phone draws the core at the background's resolution with fewer ray-march steps", () => {
    expect(coreSettings("auto", phone)).toEqual({ scale: 0.4, fps: 30, steps: 40 });
    expect(coreSettings("auto", desktop)).toEqual({ scale: 0.935, fps: 45, steps: 64 });
    // A quality picked by hand is respected on phones too.
    expect(coreSettings("high", phone).steps).toBe(64);
    expect(coreSettings("low", phone)).toEqual({ scale: 0.561, fps: 24, steps: 64 });
  });
  it("the device's reduced-motion flag stops the shaders unless the user chose to keep them moving", () => {
    const p = { motion: "full", fxSpeed: 50, fxForceMotion: false };
    expect(shouldAnimate(p, false)).toBe(true);
    expect(shouldAnimate(p, true)).toBe(false);
    expect(shouldAnimate({ ...p, fxForceMotion: true }, true)).toBe(true);
    // The site's own "off" and speed 0 always win.
    expect(shouldAnimate({ ...p, motion: "off", fxForceMotion: true }, true)).toBe(false);
    expect(shouldAnimate({ ...p, fxSpeed: 0, fxForceMotion: true }, false)).toBe(false);
  });
});

describe("animation clock (frameStep)", () => {
  const base = { now: 1000, lastDraw: 960, animate: true, fps: 30, force: false, paused: false };
  it("waits for the frame-rate cap, then advances by the real time since the last frame", () => {
    expect(frameStep({ ...base, now: 980 })).toEqual({ action: "wait" });
    expect(frameStep(base)).toEqual({ action: "draw", dt: 0.04 });
  });
  it("a forced frame (option change, resize) draws at once without stopping the clock", () => {
    // Before the fix a forced frame advanced the clock by 0, so frequent forced frames froze the animation.
    const s = frameStep({ ...base, now: 980, force: true });
    expect(s).toEqual({ action: "draw", dt: 0.02 });
    let clock = 0; let last = 0;
    for (let now = 16; now <= 2000; now += 16) {
      const r = frameStep({ now, lastDraw: last, animate: true, fps: 30, force: true, paused: false });
      if (r.action === "draw") { clock += r.dt; last = now; }
    }
    expect(clock).toBeGreaterThan(1.9);
  });
  it("pauses while the page scrolls, and a still frame never advances", () => {
    expect(frameStep({ ...base, paused: true })).toEqual({ action: "wait" });
    expect(frameStep({ ...base, animate: false, paused: true })).toEqual({ action: "draw", dt: 0 });
    expect(frameStep({ ...base, lastDraw: 0 })).toEqual({ action: "draw", dt: 0 });
  });
  it("never jumps more than 0.1 s after a long gap", () => {
    expect(frameStep({ ...base, now: 60_000 })).toEqual({ action: "draw", dt: 0.1 });
  });
});

describe("\"keep moving\" covers every animation on the site", () => {
  it("the site holds still for Animations off, and for a reduced-motion device unless keep moving is on", () => {
    expect(motionReduced("full", false, false)).toBe(false);
    expect(motionReduced("full", false, true)).toBe(true);
    expect(motionReduced("full", true, true)).toBe(false);
    expect(motionReduced("subtle", true, true)).toBe(false);
    // The site's own "off" always wins, keep moving or not.
    expect(motionReduced("off", true, false)).toBe(true);
    expect(motionReduced("off", true, true)).toBe(true);
    expect(motionReduced(undefined, false, false)).toBe(false);
  });
});

describe("3D tilt", () => {
  it("is flat in the centre and leans toward the pointer within 6°/5°", () => {
    expect(tiltFor(150, 100, 300, 200).angle).toBe(0);
    const right = tiltFor(300, 100, 300, 200);
    expect(right.ay).toBeCloseTo(6);
    expect(right.ax).toBeCloseTo(0);
    const top = tiltFor(150, 0, 300, 200);
    expect(top.ax).toBeCloseTo(5);
    const corner = tiltFor(0, 200, 300, 200);
    expect(corner.ay).toBeCloseTo(-6);
    expect(corner.ax).toBeCloseTo(-5);
  });
  it("leans less on big cards and never past the edges", () => {
    expect(Math.abs(tiltFor(700, 100, 700, 200).ay)).toBeLessThan(6);
    expect(tiltFor(9999, -50, 300, 200)).toEqual(tiltFor(300, 0, 300, 200));
  });
});

/** Runs the real boot script against a fake page and returns what it set. */
function boot(saved: Record<string, string>) {
  const store = new Map(Object.entries(saved));
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  const dataset: Record<string, string> = {};
  const window = {} as Record<string, unknown>;
  new Function("window", "localStorage", "document", PREFS_BOOT_SCRIPT)(window, localStorage, { documentElement: { dataset } });
  return { dataset, store };
}

describe("boot script (runs before first paint)", () => {
  it("a first visit gets quantum with effects and tilt on", () => {
    const { dataset, store } = boot({});
    expect(dataset).toMatchObject({ style: "quantum", fx: "on", tilt: "on", motion: "full" });
    expect(store.get("ozran.quantum")).toBe("1");
  });

  it("says whether somebody was signed in here, so that a guest's first steps do not flash for them", () => {
    expect(boot({}).dataset.signed).toBe("no");
    expect(boot({ "ozran.signedIn": "1" }).dataset.signed).toBe("yes");
  });

  it("says which network this device chose, so that the right banner is there from the start", () => {
    expect(boot({}).dataset.net).toBeUndefined();
    expect(boot({ "ozran.network": "devnet" }).dataset.net).toBe("devnet");
    expect(boot({ "ozran.network": "<b>" }).dataset.net).toBeUndefined();
  });

  it("moves the old default (glass) to quantum once, and leaves other chosen styles alone", () => {
    const moved = boot({ "ozran.prefs": JSON.stringify({ style: "glass", accent: "blue" }), "ozran.glass": "1" });
    expect(moved.dataset.style).toBe("quantum");
    expect(JSON.parse(moved.store.get("ozran.prefs")!)).toMatchObject({ style: "quantum", accent: "blue" });
    for (const style of ["cyber", "luxury", "minimal"]) {
      expect(boot({ "ozran.prefs": JSON.stringify({ style }), "ozran.glass": "1" }).dataset.style).toBe(style);
    }
  });

  it("a user who picks glass again after the move keeps it", () => {
    const { dataset } = boot({ "ozran.prefs": JSON.stringify({ style: "glass" }), "ozran.glass": "1", "ozran.quantum": "1" });
    expect(dataset.style).toBe("glass");
  });

  it("applies saved effect switches", () => {
    const { dataset } = boot({ "ozran.prefs": JSON.stringify({ fx: false, tilt3d: false, motion: "off" }), "ozran.quantum": "1" });
    expect(dataset).toMatchObject({ fx: "off", tilt: "off", motion: "off", reduceMotion: "true" });
  });

  it("puts keep moving on <html> only when it was saved as true", () => {
    const on = (saved: unknown) => boot({ "ozran.prefs": JSON.stringify({ fxForceMotion: saved }), "ozran.quantum": "1" }).dataset.forceMotion;
    expect(on(true)).toBe("on");
    for (const v of [false, "true", 1, null, undefined]) expect(on(v)).toBe("off");
    expect(boot({}).dataset.forceMotion).toBe("off");
  });

  it("survives a corrupted save", () => {
    expect(() => boot({ "ozran.prefs": "{not json" })).not.toThrow();
  });
});
