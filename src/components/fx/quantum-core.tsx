"use client";
/**
 * The landing hero's 3D object: a ray-marched crystal core that slowly morphs between an octahedron and a sphere,
 * circled by two neon rings, with an iridescent rim that follows the style's colours. It turns toward the pointer.
 *
 * Decoration only (aria-hidden, no pointer events). Off with the visual-effects switch, still with animations off,
 * absent without a GPU, and it stops drawing while scrolled out of view.
 */
import { useEffect, useRef, useState } from "react";
import { usePrefsOptional } from "@/components/providers/preferences-provider";
import { coreSettings, hexToRgb, resolvePalette, shouldAnimate, speedFactor, type Rgb } from "@/lib/fx-prefs";
import { readDeviceEnv, usePrefersReducedMotion, useShader } from "./use-shader";

// STEPS is set per device (fewer ray-march steps on phones); see coreSettings().
const FRAG_BODY = /* glsl */ `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPtr;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform float uDark;

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float sdOcta(vec3 p, float s){ p = abs(p); return (p.x + p.y + p.z - s) * 0.57735027; }
float sdTorus(vec3 p, vec2 t){ vec2 q = vec2(length(p.xz) - t.x, p.y); return length(q) - t.y; }

float core(vec3 p){
  vec3 q = p;
  q.xz *= rot(uTime * 0.45 + uPtr.x * 0.9);
  q.yz *= rot(uTime * 0.27 - uPtr.y * 0.7);
  float m = 0.5 + 0.5 * sin(uTime * 0.6);
  float d = mix(sdOcta(q, 0.66), length(q) - 0.5, m * 0.65);
  return d + 0.018 * sin(q.x * 11.0 + uTime * 2.0) * sin(q.y * 11.0) * sin(q.z * 11.0);
}
float ring1(vec3 p){ vec3 r = p; r.xy *= rot(0.55); r.xz *= rot(uTime * 0.7); return sdTorus(r, vec2(0.9, 0.016)); }
float ring2(vec3 p){ vec3 r = p; r.yz *= rot(-0.95); r.xz *= rot(-uTime * 0.5); return sdTorus(r, vec2(1.05, 0.011)); }
float map(vec3 p){ return min(core(p), min(ring1(p), ring2(p))); }

vec3 normal(vec3 p){
  vec2 e = vec2(0.002, -0.002);
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}

void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.0, 4.4);
  vec3 rd = normalize(vec3(p, -1.55));
  float t = 0.0, glowR = 0.0, glowC = 0.0;
  bool hit = false;
  for (int i = 0; i < STEPS; i++){
    vec3 pos = ro + rd * t;
    float c = core(pos);
    float r = min(ring1(pos), ring2(pos));
    float d = min(c, r);
    glowR += 0.012 / (0.01 + r * r * 60.0);
    glowC += 0.008 / (0.02 + c * c * 18.0);
    if (d < 0.0015){ hit = true; break; }
    t += d * 0.9;
    if (t > 7.5) break;
  }
  vec3 col = vec3(0.0);
  float a = 0.0;
  if (hit){
    vec3 pos = ro + rd * t;
    vec3 n = normal(pos);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 2.5);
    float isRing = step(min(ring1(pos), ring2(pos)), core(pos) + 0.0005);
    float hue = 0.5 + 0.5 * sin(dot(n, vec3(2.1, 1.3, 1.7)) * 2.4 + uTime * 0.8);
    vec3 irid = mix(mix(uC1, uC2, hue), uC3, fres);
    vec3 l = normalize(vec3(0.6, 0.8, 0.9));
    float diff = max(dot(n, l), 0.0);
    float spec = pow(max(dot(reflect(-l, n), -rd), 0.0), 40.0);
    vec3 body = irid * (0.18 + 0.55 * diff) + vec3(1.0) * spec * 0.8 + irid * fres * 1.4;
    col = mix(body, mix(uC1, uC3, hue) * 1.6, isRing);
    a = 1.0;
  }
  vec3 halo = uC1 * glowR * 0.5 + mix(uC2, uC3, 0.5) * glowC * 0.35;
  col += halo;
  a = max(a, clamp(length(halo) * 0.9, 0.0, 1.0));
  if (uDark < 0.5) col *= 0.92;
  col = 1.0 - exp(-col * 1.2);
  // Fade out well before the square's edges so the halo never ends in a hard line.
  float edge = smoothstep(0.5, 0.42, length(p));
  a *= edge;
  gl_FragColor = vec4(col * a, a);
}`;

const FRAGS = new Map<number, string>();
const fragFor = (steps: number) => {
  if (!FRAGS.has(steps)) FRAGS.set(steps, `#define STEPS ${steps}\n${FRAG_BODY}`);
  return FRAGS.get(steps)!;
};

const UNIFORMS = ["uRes", "uTime", "uPtr", "uC1", "uC2", "uC3", "uDark"] as const;

export function QuantumCore({ className }: { className?: string }) {
  const prefs = usePrefsOptional();
  const ref = useRef<HTMLCanvasElement>(null);
  const [colors, setColors] = useState<{ c: [Rgb, Rgb, Rgb]; dark: boolean } | null>(null);
  const [visible, setVisible] = useState(true);
  const reduced = usePrefersReducedMotion();
  const [env] = useState(readDeviceEnv);
  const clock = useRef(8);
  const ptr = useRef({ x: 0, y: 0, tx: 0, ty: 0 });

  const enabled = prefs.fx && prefs.style !== "minimal";
  const animate = visible && shouldAnimate(prefs, reduced);

  useEffect(() => {
    if (!enabled) return;
    const read = () => {
      const cs = getComputedStyle(document.documentElement);
      const v = (n: string) => cs.getPropertyValue(n).trim();
      setColors({
        c: resolvePalette(prefs.fxPalette, { accent: v("--accent"), metal: v("--metal-2"), signal: v("--signal") }),
        dark: document.documentElement.classList.contains("dark") || !hexToRgb(v("--bg")),
      });
    };
    read();
    const o = new MutationObserver(read);
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-style", "data-accent"] });
    return () => o.disconnect();
  }, [enabled, prefs.fxPalette]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "80px" });
    io.observe(el);
    const onMove = (e: PointerEvent) => {
      if (document.documentElement.dataset.motion !== "full") return;
      ptr.current.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      ptr.current.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    // pointerdown too: on a phone a tap is the only pointer position there is.
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    return () => { io.disconnect(); window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerdown", onMove); };
  }, [enabled]);

  const q = coreSettings(prefs.fxQuality, env);
  const state = useShader(ref, {
    frag: fragFor(q.steps),
    uniforms: UNIFORMS,
    enabled: enabled && !!colors,
    scale: q.scale,
    fps: q.fps,
    animate,
    pauseOnScroll: env.coarse,
    allowSoftware: prefs.fxQuality !== "auto",
    transparent: true,
    draw: (gl, u, dt, size) => {
      clock.current += dt * speedFactor(prefs.fxSpeed);
      const pt = ptr.current;
      const ease = 1 - Math.exp(-dt * 2.5);
      pt.x += (pt.tx - pt.x) * ease;
      pt.y += (pt.ty - pt.y) * ease;
      gl.uniform2f(u.uRes, size.w, size.h);
      gl.uniform1f(u.uTime, clock.current);
      gl.uniform2f(u.uPtr, prefs.fxPointer ? pt.x : 0, prefs.fxPointer ? pt.y : 0);
      gl.uniform3fv(u.uC1, colors!.c[0]);
      gl.uniform3fv(u.uC2, colors!.c[1]);
      gl.uniform3fv(u.uC3, colors!.c[2]);
      gl.uniform1f(u.uDark, colors!.dark ? 1 : 0);
    },
  });

  if (!enabled) return null;
  // Fresh canvas when switching between auto and a hand-picked quality (see neon-field.tsx).
  return <canvas key={prefs.fxQuality === "auto" ? "auto" : "manual"} ref={ref} aria-hidden data-print-hide data-testid="quantum-core" data-state={state} className={className} />;
}
