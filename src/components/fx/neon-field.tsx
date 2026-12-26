"use client";
/**
 * The moving neon background: one fixed, full-screen WebGL canvas behind every page, configured from
 * Settings → Appearance → Visual effects (scene, brightness, speed, colours, pointer, quality).
 *
 * It is decoration only: aria-hidden, no pointer events, not printed, and drawn behind the page content
 * (z-index -1 under the body's own background colour, which the canvas paints itself). With animations off, the OS
 * reduced-motion flag (unless the user turned on "keep moving" in Settings), or speed 0 it draws a single still frame.
 * On phones it pauses while the page scrolls. On machines without a GPU it draws nothing and the
 * style's CSS backdrop shows instead (see use-shader.ts).
 */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { usePrefsOptional } from "@/components/providers/preferences-provider";
import { hexToRgb, qualitySettings, resolvePalette, shouldAnimate, speedFactor, FX_SCENES, type Rgb } from "@/lib/fx-prefs";
import { readDeviceEnv, usePrefersReducedMotion, useShader } from "./use-shader";

const FRAG = /* glsl */ `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPtr;
uniform float uPtrOn;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform vec3 uBg;
uniform float uInt;
uniform float uDark;
uniform float uScene;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }
vec3 pal(float k){ return k < 1.0 ? mix(uC1, uC2, k) : mix(uC2, uC3, k - 1.0); }

/* Aurora: three neon ribbons over a slow nebula; they swell toward the pointer. */
vec3 aurora(vec2 p, vec2 ptr){
  float t = uTime;
  float n = fbm(p * 1.3 + vec2(t * 0.025, -t * 0.018));
  vec3 col = mix(uC2, uC1, n) * pow(n, 2.6) * 0.55;
  for (int i = 0; i < 3; i++){
    float fi = float(i);
    vec3 c = fi < 0.5 ? uC1 : (fi < 1.5 ? uC2 : uC3);
    float y = 0.22 * sin(p.x * (1.1 + fi * 0.32) + t * (0.33 + fi * 0.11) + fi * 2.1)
            + 0.16 * (fbm(vec2(p.x * 1.4 + t * 0.08, fi * 3.7)) - 0.5) + (fi - 1.0) * 0.2 + 0.05;
    vec2 d2 = p - ptr;
    float pull = uPtrOn * exp(-dot(d2, d2) * 5.0);
    y += pull * (ptr.y - y) * 0.6;
    float d = abs(p.y - y);
    float mask = smoothstep(0.15, 0.75, fbm(vec2(p.x * 1.6 - t * 0.12, fi * 5.1)));
    float core = exp(-d * 90.0) * 0.5;
    float halo = 0.010 / (d + 0.04);
    float curtain = step(y, p.y) * exp(-(p.y - y) * 5.5) * (0.55 + 0.45 * noise(vec2(p.x * 14.0 + fi * 9.0, t * 0.6))) * 0.35;
    col += c * (core + halo + curtain) * mask * (1.0 + pull * 1.5);
  }
  return col;
}

/* Grid: a neon horizon and a perspective floor flowing toward the viewer; the pointer lights the floor. */
vec3 grid(vec2 p, vec2 ptr){
  float t = uTime;
  float hz = -0.06;
  float h = p.y - hz;
  vec3 col = uC3 * exp(-abs(h) * 9.0) * 0.75 + uC2 * exp(-abs(h) * 2.5) * 0.12;
  vec2 sp = p - vec2(ptr.x * 0.12 * uPtrOn, hz + 0.21);
  float sd = length(sp);
  float bands = step(0.5, fract(sp.y * 26.0 - t * 0.4)) + step(0.0, sp.y);
  col += mix(uC3, uC1, clamp(sp.y * 2.5 + 0.5, 0.0, 1.0)) * smoothstep(0.19, 0.18, sd) * min(bands, 1.0) * 0.7;
  col += uC3 * 0.015 / (abs(sd - 0.19) + 0.02);
  if (h < 0.0){
    float px = 1.0 / uRes.y;
    float z = 0.32 / (-h + 0.004);
    vec2 g = vec2(p.x * z, z + t * 0.9);
    vec2 w = vec2(z * px * 1.6, 0.32 / (h * h + 0.0001) * px * 1.6);
    vec2 dist = abs(fract(g) - 0.5);
    float lx = smoothstep(0.5 - w.x - 0.012, 0.5, dist.x);
    float lz = smoothstep(0.5 - w.y - 0.012, 0.5, dist.y);
    float fade = exp(-z * 0.09) * (1.0 - smoothstep(0.25, 0.6, w.y));
    float fadeX = exp(-z * 0.09) * (1.0 - smoothstep(0.25, 0.6, w.x));
    vec3 lc = mix(uC1, uC2, smoothstep(-0.8, 0.8, p.x));
    col += lc * (lx * fadeX + lz * fade) * 1.1;
    vec2 d2 = p - ptr;
    col += uC3 * uPtrOn * exp(-dot(d2, d2) * 14.0) * 0.45 * step(ptr.y, hz);
    col += uC1 * exp(-z * 0.25) * 0.05;
  } else {
    col += mix(uC2, uC1, fbm(p * 2.0 + t * 0.03)) * 0.06 * exp(-h * 2.0);
  }
  return col;
}

/* Particles: three parallax layers of glowing points drifting upward over a faint nebula. */
vec3 particles(vec2 p, vec2 ptr){
  float t = uTime;
  vec3 col = mix(uC2, uC1, fbm(p * 1.2 + t * 0.02)) * 0.07;
  for (int l = 0; l < 3; l++){
    float fl = float(l);
    float sc = 7.0 + fl * 6.0;
    vec2 q = (p + ptr * uPtrOn * (0.03 + fl * 0.035)) * sc + vec2(fl * 13.1, -t * (0.18 + fl * 0.12) * sc * 0.12);
    vec2 id = floor(q);
    vec2 f = fract(q) - 0.5;
    float r = hash(id + fl * 17.0);
    vec2 off = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.7;
    float d = length(f - off);
    float tw = 0.55 + 0.45 * sin(t * (1.2 + r * 2.0) + r * 40.0);
    float on = step(0.45, r);
    float g = (exp(-d * 18.0) * 1.3 + 0.006 / (d * d + 0.012)) * tw * on * (0.55 + fl * 0.25);
    col += pal(fract(r * 7.3) * 2.0) * g;
  }
  vec2 d2 = p - ptr;
  col += uC1 * uPtrOn * exp(-dot(d2, d2) * 9.0) * 0.18;
  return col;
}

void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec2 ptr = (uPtr - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  // On a tall phone screen the aurora would only show a sliver of each wave (flat bands that barely seem to move), so
  // it is squeezed sideways to show about as much of the waves as a landscape screen does.
  float sx = clamp(1.2 * uRes.y / uRes.x, 1.0, 2.6);
  vec2 s = vec2(sx, 1.0);
  vec3 neon = uScene < 0.5 ? aurora(p * s, ptr * s) : (uScene < 1.5 ? grid(p, ptr) : particles(p, ptr));
  float vig = smoothstep(1.25, 0.25, length((uv - 0.5) * vec2(1.1, 1.3)));
  neon *= uInt * vig;
  vec3 glow = 1.0 - exp(-neon * 1.15);
  vec3 col;
  if (uDark > 0.5) {
    col = uBg + glow * 0.95;
  } else {
    float k = clamp(dot(glow, vec3(0.333)) * 0.75, 0.0, 0.34);
    vec3 tint = glow / max(max(glow.r, max(glow.g, glow.b)), 0.001);
    col = mix(uBg, mix(tint, vec3(1.0), 0.35), k);
  }
  float grain = (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col + grain, 1.0);
}`;

const UNIFORMS = ["uRes", "uTime", "uPtr", "uPtrOn", "uC1", "uC2", "uC3", "uBg", "uInt", "uDark", "uScene"] as const;

type Look = { colors: [Rgb, Rgb, Rgb]; bg: Rgb; dark: boolean };

function readLook(palette: Parameters<typeof resolvePalette>[0]): Look {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const dark = root.classList.contains("dark");
  return {
    colors: resolvePalette(palette, { accent: v("--accent"), metal: v("--metal-2"), signal: v("--signal") }),
    bg: hexToRgb(v("--bg")) ?? (dark ? [0.012, 0.016, 0.04] : [0.95, 0.96, 1]),
    dark,
  };
}

export default function NeonField() {
  const prefs = usePrefsOptional();
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();
  const [look, setLook] = useState<Look | null>(null);
  const [env] = useState(readDeviceEnv);
  const clock = useRef(12);
  const ptr = useRef({ x: 0.5, y: 0.6, tx: 0.5, ty: 0.6 });

  // Inside the app, text and tables sit right on top of the field, so it runs dimmer there than on the landing pages.
  const inApp = /\/app(\/|$)/.test(usePathname() ?? "");
  const enabled = prefs.fx && prefs.style !== "minimal";
  const animate = shouldAnimate(prefs, reduced);
  const pointerOn = prefs.fxPointer && animate && prefs.motion === "full";

  // Re-read colours when the theme, style or accent changes (they live in CSS variables).
  useEffect(() => {
    if (!enabled) return;
    const update = () => setLook(readLook(prefs.fxPalette));
    update();
    const o = new MutationObserver(update);
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-style", "data-accent"] });
    return () => o.disconnect();
  }, [enabled, prefs.fxPalette]);

  useEffect(() => {
    if (!enabled || !pointerOn) return;
    const onMove = (e: PointerEvent) => {
      ptr.current.tx = e.clientX / window.innerWidth;
      ptr.current.ty = 1 - e.clientY / window.innerHeight;
    };
    // pointerdown too: on a phone a tap is the only pointer position there is.
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerdown", onMove); };
  }, [enabled, pointerOn]);

  const q = qualitySettings(prefs.fxQuality, env);
  const state = useShader(ref, {
    frag: FRAG,
    uniforms: UNIFORMS,
    enabled: enabled && !!look,
    scale: q.scale,
    fps: q.fps,
    animate,
    allowSoftware: prefs.fxQuality !== "auto",
    pauseOnScroll: env.coarse,
    backdrop: true,
    draw: (gl, u, dt, size) => {
      const l = look!;
      clock.current += dt * speedFactor(prefs.fxSpeed) * 0.6;
      const pt = ptr.current;
      const ease = 1 - Math.exp(-dt * 3);
      pt.x += (pt.tx - pt.x) * ease;
      pt.y += (pt.ty - pt.y) * ease;
      gl.uniform2f(u.uRes, size.w, size.h);
      gl.uniform1f(u.uTime, clock.current);
      gl.uniform2f(u.uPtr, pt.x, pt.y);
      gl.uniform1f(u.uPtrOn, pointerOn ? 1 : 0);
      gl.uniform3fv(u.uC1, l.colors[0]);
      gl.uniform3fv(u.uC2, l.colors[1]);
      gl.uniform3fv(u.uC3, l.colors[2]);
      gl.uniform3fv(u.uBg, l.bg);
      gl.uniform1f(u.uInt, (prefs.fxIntensity / 100) * (l.dark ? 0.9 : 1.1) * (inApp ? 0.62 : 1));
      gl.uniform1f(u.uDark, l.dark ? 1 : 0);
      gl.uniform1f(u.uScene, FX_SCENES.indexOf(prefs.fxScene));
    },
  });

  // Published on <html> so CSS can drop the film grain while the field shows, and Settings can explain a paused field.
  useEffect(() => {
    document.documentElement.dataset.fxState = state;
    return () => { delete document.documentElement.dataset.fxState; };
  }, [state]);

  if (!enabled) return null;
  return (
    <canvas
      // A canvas keeps the WebGL settings of its first context (and "auto" may have released it), so switching between
      // auto and a hand-picked quality needs a fresh canvas.
      key={prefs.fxQuality === "auto" ? "auto" : "manual"}
      ref={ref}
      aria-hidden
      data-print-hide
      data-testid="neon-field"
      data-scene={prefs.fxScene}
      data-state={state}
      className="neon-field"
    />
  );
}
