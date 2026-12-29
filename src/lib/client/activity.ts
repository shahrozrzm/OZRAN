"use client";
/**
 * Is someone at this tab? Background refreshes stop after 15 minutes without input and resume at the next one, so a tab
 * left open does not keep the server and its database awake all day.
 */
export const IDLE_AFTER_MS = 15 * 60_000;

let last = 0;
let started = false;
const resume = new Set<() => void>();

export function noteInput(now = Date.now()) {
  const wasIdle = isIdle(now);
  last = now;
  if (wasIdle) resume.forEach((f) => f());
}

export const isIdle = (now = Date.now()) => last > 0 && now - last > IDLE_AFTER_MS;

/** Calls `fn` when input arrives after an idle time. Returns the unsubscribe function. */
export function onResume(fn: () => void): () => void {
  if (!started && typeof window !== "undefined") {
    started = true;
    last = Date.now();
    for (const e of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "focus"]) window.addEventListener(e, () => noteInput(), { passive: true, capture: true });
  }
  resume.add(fn);
  return () => { resume.delete(fn); };
}
