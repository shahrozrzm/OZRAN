"use client";
import { useSyncExternalStore } from "react";

/** One shared 1-second clock for countdowns and relative times. `null` on the server and during hydration. */
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
function subscribe(cb: () => void) {
  subs.add(cb);
  if (!timer) timer = setInterval(() => subs.forEach((f) => f()), 1000);
  return () => { subs.delete(cb); if (!subs.size && timer) { clearInterval(timer); timer = null; } };
}
const snapshot = () => Math.floor(Date.now() / 1000);
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
