"use client";
import { useEffect } from "react";
import { scrub } from "@/lib/errors/scrub";

const sent = new Set<string>();

/** Sends a scrubbed error report to OZRAN (at most 10 distinct errors per page load). Never throws. */
export function reportError(err: unknown) {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Non-error thrown");
    const message = scrub(e.message || "Unknown error", 500);
    // Wallet rejections and network drops are user choices or connectivity, not bugs.
    if (/user rejected|rejected the request|failed to fetch|load failed|networkerror|aborted|resizeobserver/i.test(message)) return;
    if (sent.has(message) || sent.size >= 10) return;
    sent.add(message);
    const body = JSON.stringify({ message, stack: e.stack ? scrub(e.stack, 4000) : undefined, path: location.pathname });
    if (navigator.sendBeacon) navigator.sendBeacon("/api/errors", new Blob([body], { type: "application/json" }));
    else void fetch("/api/errors", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {}
}

/** Catches errors nothing else handled (scripts, promises) anywhere in the app. */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (ev: ErrorEvent) => {
      // Only our own scripts: extensions and third-party scripts are not OZRAN bugs.
      if (ev.filename && !ev.filename.startsWith(location.origin)) return;
      reportError(ev.error ?? ev.message);
    };
    const onRejection = (ev: PromiseRejectionEvent) => reportError(ev.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);
  return null;
}
