"use client";
/**
 * The home page's opening: a small 3D town the visitor flies through by scrolling, one stop per word of the headline
 * (build, launch, analyze, manage). The words and links are ordinary page content, in the server's HTML; the town
 * behind them is decoration and hidden from screen readers.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, Pause, Play, Rocket } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { isRtl } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import { LazyWalletButton } from "@/components/shell/lazy-wallet";
import { usePrefsOptional } from "@/components/providers/preferences-provider";
import { setBackdropCovered, usePrefersReducedMotion } from "@/components/fx/use-shader";
import { shouldAnimate, speedFactor } from "@/lib/fx-prefs";
import { cn } from "@/lib/utils";
import { CityLight } from "./light";
import type { Engine } from "./engine";
import { clamp, headlineWords, mix, skyAt, STOPS, storyPosition, textOpacity, toneAt } from "./story";

const CHAPTERS = [
  { key: "creator", href: "/app/create" },
  { key: "launchpad", href: "/app/launchpad" },
  { key: "scanner", href: "/app/market" },
  { key: "vaults", href: "/app/vaults" },
] as const;

/** Three buttons fit in two rows on a phone. */
const COMPACT = "max-sm:h-11 max-sm:px-4 max-sm:text-sm";

type Mode = "loading" | "city" | "light";

export function CityHero() {
  const t = useTranslations("landing");
  const locale = useLocale();
  const prefs = usePrefsOptional();
  const reduced = usePrefersReducedMotion();
  const section = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [stop, setStop] = useState(0);

  const wanted = prefs.fx && prefs.style !== "minimal";
  const animate = shouldAnimate(prefs, reduced);
  const moving = animate && !paused;
  const mode: Mode = !wanted || failed ? "light" : ready ? "city" : "loading";
  const textSide = isRtl(locale) ? -1 : 1;

  // Scroll positions of the chapters, measured when the layout changes and not on every frame.
  const keys = useRef<number[]>([0]);
  const reach = useRef<number[]>([]);
  const position = useCallback(() => storyPosition(window.scrollY, keys.current), []);
  const live = useRef({ moving, speed: 1, pointer: true, animate });
  useEffect(() => {
    live.current = { moving, speed: speedFactor(prefs.fxSpeed), pointer: prefs.fxPointer && prefs.motion === "full", animate };
    engine.current?.redraw();
  }, [moving, animate, prefs.fxSpeed, prefs.fxPointer, prefs.motion]);

  useEffect(() => {
    const el = section.current!;
    const chapters = [...el.querySelectorAll<HTMLElement>("[data-chapter]")];
    let raf = 0, tone = "", height = 0;
    const update = () => {
      raf = 0;
      const at = position(), last = keys.current.length - 1, screen = window.innerHeight;
      const past = Math.max(0, window.scrollY - keys.current[last]) / screen; // the last chapter leaves with the city
      chapters.forEach((c, i) => {
        const text = c.firstElementChild as HTMLElement;
        const o = clamp(textOpacity(at, i) - (i === last ? past * 1.6 : 0), 0, 1);
        text.style.opacity = String(o);
        text.style.visibility = o ? "" : "hidden";
      });
      if (toneAt(at) !== tone) el.dataset.tone = tone = toneAt(at);
      el.style.setProperty("--city-sky", `rgb(${skyAt(at).map((v) => Math.round(v * 255)).join(" ")})`);
      setStop(Math.round(at));
      const box = el.getBoundingClientRect();
      setBackdropCovered(box.top <= 0 && box.bottom >= screen);
      el.toggleAttribute("data-leaving", box.bottom < screen);
      el.toggleAttribute("data-past", box.bottom < 64); // the header is over the rest of the page
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    const measure = () => {
      // A phone's address bar changes the height by a little while scrolling; measuring again then would make the camera jump.
      if (!height || Math.abs(window.innerHeight - height) > 140) height = window.innerHeight;
      const top = el.getBoundingClientRect().top + window.scrollY;
      keys.current = chapters.map((c) => Math.max(0, top + c.offsetTop + c.offsetHeight - height));
      reach.current = chapters.map((c) => Math.min(0.9, (c.offsetHeight - (c.firstElementChild as HTMLElement).offsetTop) / height));
      schedule();
    };
    const sized = new ResizeObserver(measure);
    sized.observe(el);
    for (const c of chapters) sized.observe(c);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", schedule, { passive: true });
    measure();
    return () => {
      cancelAnimationFrame(raf);
      sized.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", schedule);
      setBackdropCovered(false);
    };
  }, [position]);

  useEffect(() => {
    if (!wanted || failed) return;
    let gone = false;
    const load = () => import("./engine").then(({ startCity }) => {
      if (gone || !host.current) return;
      engine.current = startCity({
        host: host.current, textSide, quality: prefs.fxQuality,
        live: () => live.current,
        // Without motion there is no flight: the picture changes from stop to stop.
        story: () => (live.current.animate ? position() : Math.round(position())),
        textReach: (at) => { const i = Math.floor(at), r = reach.current; return mix(r[i] ?? 0.42, r[i + 1] ?? r[i] ?? 0.42, at - i); },
        onReady: () => setReady(true),
        onLight: () => setFailed(true),
      });
      if (!engine.current) setFailed(true);
    }).catch(() => { if (!gone) setFailed(true); });
    // After the page is usable: building the town takes a moment on a slow phone.
    const idle = typeof window.requestIdleCallback === "function";
    const id = idle ? window.requestIdleCallback(load, { timeout: 1500 }) : window.setTimeout(load, 300);
    return () => {
      gone = true;
      if (idle) window.cancelIdleCallback(id); else window.clearTimeout(id);
      engine.current?.stop();
      engine.current = null;
      setReady(false);
    };
  }, [wanted, failed, textSide, prefs.fxQuality, position]);

  // A quality picked by hand allows more than "auto" does, so it gets a new try.
  const [triedWith, setTriedWith] = useState(prefs.fxQuality);
  if (triedWith !== prefs.fxQuality) { setTriedWith(prefs.fxQuality); setFailed(false); }

  const words = headlineWords(t("headline"));
  return (
    <section ref={section} className="city" data-testid="city" data-mode={mode} data-stop={stop} data-moving={moving} data-tone="day" data-no-reveal style={{ "--city-sky": STOPS[0].sky } as React.CSSProperties}>
      <div className="city-stage" aria-hidden data-print-hide>
        <div ref={host} className="absolute inset-0" />
        {mode === "light" && <CityLight stop={stop} moving={moving} />}
      </div>
      <div className="city-chapters">
        <div className="city-chapter city-first" data-chapter>
          <div className="city-text">
            <h1 className="font-display">{words.map((w, i) => <span key={i} className="hero-word inline-block" style={{ animationDelay: `${i * 90}ms` }}>{w}&nbsp;</span>)}</h1>
            <p>{t("sub")}</p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5 sm:mt-8 sm:gap-3">
              <Button size="lg" variant="primary" asChild className={COMPACT}><Link href="/app">{t("explore")} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
              <Button size="lg" variant="outline" asChild className={COMPACT}><Link href="/app/create"><Rocket /> {t("launchToken")}</Link></Button>
              <LazyWalletButton variant="outline" className={cn("h-12 rounded-xl px-5 text-[15px]", COMPACT)} />
            </div>
          </div>
        </div>
        {CHAPTERS.map((c, i) => (
          <div key={c.key} className="city-chapter" data-chapter>
            <div className="city-text">
              <h2 className="font-display">{words[i]}</h2>
              <p>{t(`features.${c.key}.body`)}</p>
              <Button size="lg" variant="primary" asChild className="mt-6 sm:mt-8"><Link href={c.href}>{t(`features.${c.key}.title`)} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
            </div>
          </div>
        ))}
      </div>
      {animate && (
        <div className="city-controls" data-print-hide>
          <button type="button" data-testid="city-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? t("cityPlay") : t("cityPause")} title={paused ? t("cityPlay") : t("cityPause")}>
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </button>
        </div>
      )}
    </section>
  );
}
