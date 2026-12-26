/**
 * Runs the city on a canvas of its own: size, speed, pointer and pausing. Loaded after the page's text (dynamic
 * import), so the first paint never waits for it.
 *
 *  - Nothing is drawn while the tab is hidden or the city is scrolled away.
 *  - A device that cannot keep up gets fewer pixels first, and the light version (plain CSS) if that is not enough.
 *  - Software rendering is refused unless the visitor picked a quality by hand, as for the neon background.
 */
import type { FxQuality } from "@/lib/fx-prefs";
import { readDeviceEnv, isSoftwareRenderer } from "@/components/fx/use-shader";
import { createCity } from "./renderer";
import { SpeedKeeper } from "./story";

export type EngineOptions = {
  host: HTMLElement;
  textSide: 1 | -1;
  quality: FxQuality;
  /** Read on every frame, so the pause button and the settings need no restart. */
  live: () => { moving: boolean; speed: number; pointer: boolean };
  story: () => number;
  /** Share of the screen height the text covers at a story position. */
  textReach: (story: number) => number;
  /** This device cannot show the city: use the light version. */
  onLight: () => void;
  onReady: () => void;
};
export type Engine = { redraw: () => void; stop: () => void };

export function startCity(o: EngineOptions): Engine | null {
  const env = readDeviceEnv(), allowSoftware = o.quality !== "auto";
  const canvas = document.createElement("canvas");
  canvas.className = "city-canvas";
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, depth: true, powerPreference: "default", failIfMajorPerformanceCaveat: !allowSoftware });
  if (!gl || (!allowSoftware && isSoftwareRenderer(gl))) { gl?.getExtension("WEBGL_lose_context")?.loseContext(); return null; }
  const city = createCity(gl, env.coarse ? 1024 : 2048);
  if (!city) { gl.getExtension("WEBGL_lose_context")?.loseContext(); return null; }
  o.host.append(canvas);

  const keeper = new SpeedKeeper();
  const density = Math.min(env.dpr, o.quality === "high" ? 2 : 1.6) * (o.quality === "low" ? 0.6 : 1);
  const pointer: [number, number] = [0, 0], aim: [number, number] = [0, 0];
  let raf = 0, last = 0, time = 2, seen = false, stopped = false, first = true, drawn = -1, forced = true;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    visible.disconnect();
    sized.disconnect();
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("touchmove", onTouch);
    window.removeEventListener("touchend", onRelease);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.remove();
    city.dispose();
  };
  const giveUp = () => { stop(); o.onLight(); };

  function frame(now: number) {
    raf = 0;
    if (stopped || !seen || document.hidden) return;
    const { moving, speed, pointer: follow } = o.live();
    const seconds = last ? (now - last) / 1000 : 0;
    last = moving ? now : 0;
    const story = o.story();
    if (moving) {
      time += Math.min(seconds, 0.1) * speed;
      const ease = 1 - Math.exp(-seconds * 5);
      for (const i of [0, 1]) pointer[i] += ((follow ? aim[i] : 0) - pointer[i]) * ease;
    }
    if (moving || forced || story !== drawn) {
      const scale = density * keeper.scale, width = Math.max(2, Math.round(canvas.clientWidth * scale)), height = Math.max(2, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      city!.draw({ time, story, pointer, width, height, textSide: o.textSide, textReach: o.textReach(story) });
      drawn = story;
      forced = false;
      if (first) { first = false; canvas.dataset.on = ""; o.onReady(); }
    }
    if (!moving) return; // the next scroll, resize or setting draws again
    if (seconds && keeper.sample(seconds) === "light") return giveUp();
    schedule();
  }
  function schedule() { if (!raf && !stopped) raf = requestAnimationFrame(frame); }
  function wake() { last = 0; keeper.restart(); forced = true; schedule(); }
  function onLost(e: Event) { e.preventDefault(); giveUp(); }
  const at = (x: number, y: number) => { aim[0] = (x / innerWidth) * 2 - 1; aim[1] = 1 - (y / innerHeight) * 2; };
  function onPointer(e: PointerEvent) { if (e.pointerType === "mouse") at(e.clientX, e.clientY); }
  function onTouch(e: TouchEvent) { at(e.touches[0].clientX, e.touches[0].clientY); }
  function onRelease() { aim[0] *= 0.25; aim[1] *= 0.25; }

  const visible = new IntersectionObserver(([e]) => { const was = seen; seen = e.isIntersecting; if (seen && !was) wake(); });
  const sized = new ResizeObserver(() => { forced = true; schedule(); });
  visible.observe(o.host);
  sized.observe(o.host);
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("touchmove", onTouch, { passive: true });
  window.addEventListener("touchend", onRelease, { passive: true });
  canvas.addEventListener("webglcontextlost", onLost);
  return { redraw: wake, stop };
}
