"use client";
/**
 * Site-wide scroll reveal: cards (and items of `.scroll-reveal` lists in browsers without CSS
 * scroll-driven animations) that start BELOW the visible screen fade and rise in when they are
 * scrolled to. Works on every page, including content that loads later, with one
 * IntersectionObserver and one MutationObserver.
 *
 * Safety:
 *  - Only JS adds the hidden state, so without JavaScript (and for search engines) everything shows.
 *  - Content already on screen is never hidden (it keeps the normal card rise on load).
 *  - Nothing happens when Animations is "off" or the OS asks for reduced motion (unless "Keep moving"
 *    is on); CSS also forces pending items visible in those modes and when printing.
 *  - Sticky/fixed elements, cards inside cards and anything under `[data-no-reveal]` are skipped.
 */
import { useEffect } from "react";
import { PREFS_KEY } from "@/components/providers/preferences-provider";
import { motionReduced } from "@/lib/fx-prefs";

const PENDING = "rv-pending";
const IN = "rv-in";
const DONE = "rv-done";
const STAGGER_MS = 60;
const MAX_STAGGER_MS = 240;
const SETTLE_MS = 750;

/**
 * Animations "off", or OS reduced motion without "Keep moving". Saved preferences are read too: on first load they
 * can reach <html> a moment later.
 */
function motionOff() {
  const d = document.documentElement.dataset;
  let saved: { motion?: string; fxForceMotion?: unknown } = {};
  try { saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") ?? {}; } catch {}
  const motion = d.motion === "off" || saved.motion === "off" ? "off" : d.motion;
  const force = d.forceMotion === "on" || saved.fxForceMotion === true;
  return motionReduced(motion, force, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/**
 * What reveals: cards; page sections that hold no cards (text sections such as About); anything
 * marked `data-reveal`; and, without CSS scroll timelines, items of `.scroll-reveal` lists.
 */
const BASE = "main .card, main section, main [data-reveal]";

function candidates(root: ParentNode, cssListReveal: boolean): HTMLElement[] {
  const sel = cssListReveal ? BASE : `${BASE}, main .scroll-reveal > *`;
  const out: HTMLElement[] = [];
  const self = root instanceof HTMLElement && root.matches(sel) ? [root] : [];
  for (const el of [...self, ...root.querySelectorAll<HTMLElement>(sel)]) {
    if (el.classList.contains(PENDING) || el.classList.contains(IN) || el.classList.contains(DONE)) continue;
    if (el.closest("[data-no-reveal]")) continue;
    if (el.parentElement?.closest(".card, [data-reveal]")) continue; // the outer block animates, not each inner one
    if (el.tagName === "SECTION" && el.querySelector(".card, [data-reveal], [data-no-reveal], section")) continue; // its parts animate instead
    if (cssListReveal && el.parentElement?.classList.contains("scroll-reveal")) continue; // CSS handles these
    out.push(el);
  }
  return out;
}

export function useScrollReveal() {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || typeof MutationObserver === "undefined") return;
    const cssListReveal = typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()");
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const pending = new Set<HTMLElement>();

    /** Animate items in (staggered in reading order), or show them at once when `instant`. */
    const reveal = (els: HTMLElement[], instant = false) => {
      els.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      els.forEach((el, i) => {
        if (!pending.delete(el)) return;
        io.unobserve(el);
        if (instant) { el.classList.replace(PENDING, DONE); return; }
        el.style.transitionDelay = `${Math.min(i * STAGGER_MS, MAX_STAGGER_MS)}ms`;
        el.classList.replace(PENDING, IN);
        const t = setTimeout(() => {
          timers.delete(t);
          el.classList.replace(IN, DONE);
          el.style.removeProperty("transition-delay");
        }, SETTLE_MS + MAX_STAGGER_MS);
        timers.add(t);
      });
    };

    const io = new IntersectionObserver(
      (entries) => reveal(entries.filter((e) => e.isIntersecting).map((e) => e.target as HTMLElement)),
      { rootMargin: "0px 0px -8% 0px", threshold: 0.01 },
    );

    const scan = (root: ParentNode) => {
      if (motionOff()) return;
      const fold = window.innerHeight;
      for (const el of candidates(root, cssListReveal)) {
        const r = el.getBoundingClientRect();
        if (r.top < fold || r.height === 0) continue; // on screen already, or hidden: leave it alone
        const pos = getComputedStyle(el).position;
        if (pos === "sticky" || pos === "fixed") continue;
        el.classList.add(PENDING);
        pending.add(el);
        io.observe(el);
      }
    };

    let frame = 0;
    const queue = new Set<Element>();
    const mo = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n instanceof Element && n.closest("main")) queue.add(n);
      if (!queue.size || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const roots = [...queue];
        queue.clear();
        for (const n of roots) if (n.isConnected) scan(n);
      });
    });

    // Backup to the observer, on every scroll of the page or of any scroll container: items that
    // reached the screen animate in; items a fast scroll or a jump (End key, anchor link) carried
    // past the screen show at once. Browsers differ in when observers fire; this does not depend on it.
    let scrollFrame = 0;
    const onScroll = () => {
      if (scrollFrame || !pending.size) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        const fold = window.innerHeight;
        const above: HTMLElement[] = [];
        const onScreen: HTMLElement[] = [];
        for (const el of pending) {
          if (!el.isConnected) { pending.delete(el); io.unobserve(el); continue; }
          const r = el.getBoundingClientRect();
          if (r.bottom < 0) above.push(el);
          else if (r.top < fold * 0.92) onScreen.push(el);
        }
        reveal(above, true);
        reveal(onScreen);
      });
    };

    scan(document);
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      cancelAnimationFrame(scrollFrame);
      mo.disconnect();
      io.disconnect();
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      // Never leave anything hidden behind (React may run this effect again, e.g. Strict Mode in development).
      for (const el of pending) el.classList.remove(PENDING);
      for (const el of document.querySelectorAll<HTMLElement>(`.${IN}`)) { el.classList.replace(IN, DONE); el.style.removeProperty("transition-delay"); }
    };
  }, []);
}
