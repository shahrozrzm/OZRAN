"use client";
/**
 * Site-wide motion details, all cheap and all switched off by the Animations setting ("off") and the OS
 * reduced-motion flag:
 *  - Spotlight: on pointer devices, the card under the mouse gets a soft light that follows it (CSS vars --mx/--my,
 *    drawn by `.card::after` in globals.css). One passive listener for the whole page, at most one update per frame.
 *  - Route progress: a thin bar at the top while an internal link loads, finished when the path changes.
 *  - Scroll reveal: cards below the first screen fade and rise in when scrolled to (use-scroll-reveal.ts).
 */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useScrollReveal } from "@/components/motion/use-scroll-reveal";

const motionOff = () =>
  document.documentElement.dataset.motion === "off" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function useSpotlight() {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    let last: HTMLElement | null = null;
    const onMove = (e: PointerEvent) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const card = (e.target as Element | null)?.closest?.<HTMLElement>(".card") ?? null;
        if (last && last !== card) last.removeAttribute("data-lit");
        last = card;
        if (!card || motionOff()) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
        card.setAttribute("data-lit", "");
      });
    };
    const onLeave = () => { last?.removeAttribute("data-lit"); last = null; };
    document.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);
}

function RouteProgress() {
  const pathname = usePathname();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      if (motionOff()) return;
      clearTimeout(timer.current);
      setState("loading");
      // Never leave the bar hanging if navigation is cancelled.
      timer.current = setTimeout(() => setState("idle"), 10_000);
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);

  useEffect(() => {
    setState((s) => {
      if (s !== "loading") return s;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setState("idle"), 400);
      return "done";
    });
  }, [pathname]);

  if (state === "idle") return null;
  return <div aria-hidden data-print-hide className="route-progress" data-state={state} />;
}

export function Fx() {
  useSpotlight();
  useScrollReveal();
  return <RouteProgress />;
}
