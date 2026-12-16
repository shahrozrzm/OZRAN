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
 *  - Nothing happens when Animations is "off" or the OS asks for reduced motion; CSS also forces
 *    pending items visible in those modes and when printing.
 *  - Sticky/fixed elements, cards inside cards and anything under `[data-no-reveal]` are skipped.
 */
import { useEffect } from "react";

const PENDING = "rv-pending";
const IN = "rv-in";
const DONE = "rv-done";
const STAGGER_MS = 60;
const MAX_STAGGER_MS = 240;
const SETTLE_MS = 750;

function motionOff() {
  return document.documentElement.dataset.motion === "off" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).map((e) => e.target as HTMLElement);
        visible.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        visible.forEach((el, i) => {
          io.unobserve(el);
          pending.delete(el);
          el.style.transitionDelay = `${Math.min(i * STAGGER_MS, MAX_STAGGER_MS)}ms`;
          el.classList.replace(PENDING, IN);
          const t = setTimeout(() => {
            timers.delete(t);
            el.classList.replace(IN, DONE);
            el.style.removeProperty("transition-delay");
          }, SETTLE_MS + MAX_STAGGER_MS);
          timers.add(t);
        });
      },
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

    // A fast scroll or a jump (End key, anchor link) can carry items from below the screen to above
    // it between two frames; the observer never sees them intersect. Show those at once.
    let scrollFrame = 0;
    const onScroll = () => {
      if (scrollFrame || !pending.size) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        for (const el of pending) {
          if (!el.isConnected) { pending.delete(el); continue; }
          if (el.getBoundingClientRect().bottom < 0) {
            io.unobserve(el);
            pending.delete(el);
            el.classList.replace(PENDING, DONE);
          }
        }
      });
    };

    scan(document);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(scrollFrame);
      mo.disconnect();
      io.disconnect();
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, []);
}
