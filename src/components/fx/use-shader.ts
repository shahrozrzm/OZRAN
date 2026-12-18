"use client";
/**
 * A small WebGL1 runner for full-canvas fragment shaders (the neon background and the hero's 3D core).
 *
 * Cost rules, because these run on every page:
 *  - The canvas is drawn at a fraction of its CSS size (`scale`) and capped at `fps` frames a second.
 *  - Nothing is drawn while the tab is hidden; a still frame is drawn once and then the loop stops (`animate: false`).
 *  - Software rendering (no GPU, e.g. a remote desktop or a CI browser) is refused unless `allowSoftware` is set, so a
 *    machine without a graphics card never spends its CPU on decoration.
 *  - If the GPU drops the context, drawing stops and the state says so; the page keeps its CSS background.
 * Nothing here talks to the network or the server.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";

export type ShaderState = "idle" | "running" | "static" | "software" | "unsupported" | "lost";

export type Uniforms = Record<string, WebGLUniformLocation | null>;

export type ShaderOptions = {
  frag: string;
  /** Uniform names the shader reads (looked up once). */
  uniforms: readonly string[];
  enabled: boolean;
  /** Canvas pixels per CSS pixel. */
  scale: number;
  fps: number;
  /** false draws one still frame (motion off, speed 0). */
  animate: boolean;
  /** Draw on a software renderer anyway (the user picked a quality level by hand). */
  allowSoftware: boolean;
  /** Transparent canvas (composited over the page) instead of an opaque one. */
  transparent?: boolean;
  /** Called before every draw: set uniforms here. `dt` is seconds since the last frame (0 for a still frame). */
  draw: (gl: WebGLRenderingContext, u: Uniforms, dt: number, size: { w: number; h: number }) => void;
};

const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    if (process.env.NODE_ENV !== "production") console.warn("[fx] shader compile failed", gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function isSoftwareRenderer(gl: WebGLRenderingContext): boolean {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

/** Device facts for qualitySettings(); these components only render in the browser (dynamic, ssr: false). */
export function readDeviceEnv(): { dpr: number; coarse: boolean; cores: number } {
  if (typeof window === "undefined") return { dpr: 1, coarse: false, cores: 4 };
  return { dpr: window.devicePixelRatio || 1, coarse: window.matchMedia("(pointer: coarse)").matches, cores: navigator.hardwareConcurrency || 4 };
}

const REDUCED = "(prefers-reduced-motion: reduce)";
/** The OS "reduce motion" flag, live. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(REDUCED);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

/** Runs `opts.frag` on `canvasRef` and reports what happened. Options may change on every render. */
export function useShader(canvasRef: RefObject<HTMLCanvasElement | null>, opts: ShaderOptions): ShaderState {
  const optsRef = useRef(opts);
  // The draw loop reads the latest options without restarting; updated before the redraw effect below runs.
  useLayoutEffect(() => { optsRef.current = opts; });
  const kick = useRef<() => void>(() => {});
  const [failure, setFailure] = useState<ShaderState | null>(null);
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);
  const { enabled, frag, allowSoftware, transparent } = opts;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!enabled || !canvas) return;
    const attrs: WebGLContextAttributes = {
      alpha: !!transparent, antialias: false, depth: false, stencil: false, premultipliedAlpha: true,
      preserveDrawingBuffer: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: !allowSoftware,
    };
    let gl: WebGLRenderingContext | null = null;
    try { gl = canvas.getContext("webgl", attrs) as WebGLRenderingContext | null; } catch { gl = null; }
    if (!gl) {
      // With the caveat flag on, a null context usually means "software only"; check without it to tell them apart.
      let soft = false;
      if (!allowSoftware) {
        try {
          const probe = document.createElement("canvas").getContext("webgl") as WebGLRenderingContext | null;
          soft = !!probe;
          probe?.getExtension("WEBGL_lose_context")?.loseContext();
        } catch {}
      }
      setFailure(soft ? "software" : "unsupported");
      return;
    }
    if (!allowSoftware && isSoftwareRenderer(gl)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      setFailure("software");
      return;
    }
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
    const program = gl.createProgram();
    if (!vs || !fs || !program) { setFailure("unsupported"); return; }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { setFailure("unsupported"); return; }
    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    // One triangle that covers the whole viewport.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u: Uniforms = {};
    for (const name of optsRef.current.uniforms) u[name] = gl.getUniformLocation(program, name);

    let raf = 0;
    let lastDraw = 0;
    let disposed = false;
    const size = { w: 0, h: 0 };
    const resize = () => {
      const s = optsRef.current.scale;
      const w = Math.max(1, Math.round(canvas.clientWidth * s));
      const h = Math.max(1, Math.round(canvas.clientHeight * s));
      if (w !== size.w || h !== size.h) {
        size.w = w; size.h = h;
        canvas.width = w; canvas.height = h;
        gl!.viewport(0, 0, w, h);
      }
    };
    const frame = (now: number) => {
      raf = 0;
      if (disposed || gl!.isContextLost()) return;
      const o = optsRef.current;
      if (o.animate && lastDraw && now - lastDraw < 1000 / o.fps - 2) { schedule(); return; }
      const dt = o.animate && lastDraw ? Math.min(0.1, (now - lastDraw) / 1000) : 0;
      lastDraw = o.animate ? now : 0;
      resize();
      o.draw(gl!, u, dt, size);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      if (o.animate && !document.hidden) schedule();
    };
    const schedule = () => { if (!raf && !disposed) raf = requestAnimationFrame(frame); };
    kick.current = () => { lastDraw = 0; schedule(); };

    const onVisibility = () => { if (!document.hidden) kick.current(); };
    const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; setReady(false); setFailure("lost"); };
    const onRestored = () => { setFailure(null); setGeneration((g) => g + 1); };
    const ro = new ResizeObserver(() => kick.current());
    ro.observe(canvas);
    document.addEventListener("visibilitychange", onVisibility);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    setFailure(null);
    setReady(true);
    schedule();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      kick.current = () => {};
      setReady(false);
      gl!.deleteBuffer(buf);
      gl!.deleteProgram(program);
      gl!.deleteShader(vs);
      gl!.deleteShader(fs);
    };
  }, [canvasRef, enabled, frag, allowSoftware, transparent, generation]);

  // Any option change (scene, colours, speed, motion) redraws; a still canvas otherwise never repaints.
  useEffect(() => { kick.current(); });

  if (!enabled) return "idle";
  if (failure) return failure;
  if (!ready) return "idle";
  return opts.animate ? "running" : "static";
}
