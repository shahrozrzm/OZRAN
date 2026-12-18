import { devices, expect, test, type Browser, type Locator, type Page } from "@playwright/test";

/**
 * Quantum style, the neon background and its settings, and the 3D card tilt.
 *
 * The background's drawing state depends on the machine: CI browsers usually have only software WebGL, which the
 * "auto" quality refuses on purpose ("software"), and some have no WebGL ("unsupported"). Tests that need real frames
 * choose a quality by hand (which allows software rendering) and skip, saying why, when the browser has no WebGL.
 */
const DRAWN = ["running", "static", "software", "unsupported"];
const field = (page: Page) => page.getByTestId("neon-field");
/** Seeds saved preferences once per tab (later reloads keep whatever the test changed since). */
const prefs = (page: Page, p: Record<string, unknown>) =>
  page.addInitScript((v) => {
    if (sessionStorage.getItem("fx-seeded")) return;
    localStorage.setItem("ozran.prefs", JSON.stringify(v));
    sessionStorage.setItem("fx-seeded", "1");
  }, p);
/** The controls are in the server HTML before React attaches handlers; repeat the click until it takes effect. */
async function clickUntil(page: Page, testid: string, check: () => Promise<void>) {
  await expect(async () => {
    await page.getByTestId(testid).click();
    await check();
  }).toPass({ timeout: 30_000 });
}
/** Moves the mouse over the right, upper part of `target` (small steps, so pointermove fires) until `check` passes. */
async function hoverUntil(page: Page, target: Locator, check: () => Promise<void>) {
  await target.scrollIntoViewIfNeeded();
  let step = 0;
  await expect(async () => {
    const box = (await target.boundingBox())!;
    step = (step + 1) % 4;
    await page.mouse.move(box.x + box.width * (0.86 + step * 0.02), box.y + box.height * (0.24 - step * 0.02));
    await check();
  }).toPass({ timeout: 30_000 });
}
const hasWebGL = (page: Page) => page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
/** A phone (Pixel 7: touch, no hover) in its own context, with saved preferences and a WebGL draw counter. */
async function phonePage(browser: Browser, baseURL: string | undefined, p: Record<string, unknown>, reducedMotion: "reduce" | "no-preference") {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL, reducedMotion });
  await ctx.addInitScript(countDraws);
  await ctx.addInitScript((v) => localStorage.setItem("ozran.prefs", JSON.stringify(v)), p);
  return { ctx, page: await ctx.newPage() };
}
/** Counts every WebGL draw on the page in window.__draws (both canvases draw exactly once per frame). */
function countDraws() {
  const w = window as unknown as { __draws: number };
  w.__draws = 0;
  const orig = WebGLRenderingContext.prototype.drawArrays;
  WebGLRenderingContext.prototype.drawArrays = function (...a: Parameters<typeof orig>) { w.__draws++; return orig.apply(this, a); };
}
const draws = (page: Page) => page.evaluate(() => (window as unknown as { __draws: number }).__draws);
/** Draws during `ms` while the page is either still or being scrolled up and down every 30 ms. */
async function drawsDuring(page: Page, ms: number, scrolling: boolean) {
  const before = await draws(page);
  await page.evaluate(async ([ms, scrolling]) => {
    const end = performance.now() + (ms as number);
    let dir = 1;
    while (performance.now() < end) {
      if (scrolling) { window.scrollBy(0, 60 * dir); dir = -dir; }
      await new Promise((r) => setTimeout(r, 30));
    }
  }, [ms, scrolling] as const);
  return (await draws(page)) - before;
}

/**
 * Adds probe elements that use the site's own animated classes (independent of live data), reads what the browser
 * computed for them, and removes them: the ticker marquee, the confirmation pop, and Tailwind's motion-reduce variant.
 */
async function motionProbe(page: Page) {
  return page.evaluate(() => {
    const host = document.createElement("div");
    host.setAttribute("data-no-reveal", "");
    host.innerHTML = '<div class="ticker"><div class="ticker-track">a</div></div><span class="success-pop">b</span><span class="motion-reduce:hidden">c</span>';
    document.querySelector("main")!.appendChild(host);
    const [ticker, pop, ping] = [host.querySelector(".ticker-track")!, host.querySelector(".success-pop")!, host.children[2]];
    const out = {
      force: document.documentElement.dataset.forceMotion,
      ticker: getComputedStyle(ticker).animationName,
      pop: getComputedStyle(pop).animationDuration,
      ping: getComputedStyle(ping).display,
    };
    host.remove();
    return out;
  });
}
const STILL = { force: "off", ticker: "none", ping: "none" };
/** Items the scroll reveal has picked up (it only runs when the page may move). */
const revealed = (page: Page) => page.locator("main .rv-pending, main .rv-in, main .rv-done").count();

test.describe("Quantum style and neon background", () => {
  test("is the default: quantum style, effects on, a decorative canvas behind the page", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-style", "quantum");
    await expect(html).toHaveAttribute("data-fx", "on");
    await expect(field(page)).toHaveAttribute("aria-hidden", "true");
    await expect.poll(() => field(page).getAttribute("data-state")).not.toBe("idle");
    expect(DRAWN).toContain(await field(page).getAttribute("data-state"));
    const css = await field(page).evaluate((el) => { const s = getComputedStyle(el); return { pe: s.pointerEvents, z: s.zIndex, pos: s.position }; });
    expect(css).toEqual({ pe: "none", z: "-1", pos: "fixed" });
    // The canvas never blocks clicks: the main call to action is still the element under its centre.
    const cta = page.locator('main a[href$="/app"]').first();
    const box = (await cta.boundingBox())!;
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("a")?.getAttribute("href"), [box.x + box.width / 2, box.y + box.height / 2]);
    expect(hit).toMatch(/\/app$/);
  });

  test("moves the old default (glass) to quantum once, and keeps another chosen style", async ({ browser }) => {
    for (const [saved, expected] of [["glass", "quantum"], ["cyber", "cyber"], ["minimal", "minimal"]]) {
      const ctx = await browser.newContext();
      await ctx.addInitScript((s) => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("ozran.prefs", JSON.stringify({ style: s })); localStorage.setItem("ozran.glass", "1"); sessionStorage.setItem("seeded", "1"); } }, saved);
      const page = await ctx.newPage();
      await page.goto("/faq");
      await expect(page.locator("html")).toHaveAttribute("data-style", expected);
      if (expected === "minimal") await expect(field(page)).toHaveCount(0); // Minimal has no background effects.
      await ctx.close();
    }
  });

  test("Settings: switch off, change scene, colours and brightness; all persist", async ({ page }) => {
    await page.goto("/app/settings?tab=appearance");
    const card = page.getByTestId("fx-card");
    await expect(card).toBeVisible();
    await clickUntil(page, "fx-scene-grid", () => expect(field(page)).toHaveAttribute("data-scene", "grid", { timeout: 1000 }));
    await page.getByTestId("fx-palette-sunset").click();
    await expect(page.getByTestId("fx-palette-sunset")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("fx-intensity").fill("35");
    await page.getByTestId("fx-quality-low").click();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("ozran.prefs") ?? "{}"));
    expect(saved).toMatchObject({ fxScene: "grid", fxPalette: "sunset", fxIntensity: 35, fxQuality: "low" });

    await page.getByTestId("fx-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-fx", "off");
    await expect(field(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-fx", "off");
    await expect(field(page)).toHaveCount(0);
    await expect(page.getByTestId("fx-intensity")).toHaveValue("35");

    await page.getByTestId("fx-reset").click();
    await expect(page.locator("html")).toHaveAttribute("data-fx", "on");
    await expect(field(page)).toHaveAttribute("data-scene", "aurora");
  });

  test("Settings: every effects control is labelled in Persian (RTL)", async ({ page }) => {
    await page.goto("/fa/app/settings?tab=appearance");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const card = page.getByTestId("fx-card");
    await expect(card.getByText("جلوه‌های تصویری")).toBeVisible();
    await expect(page.getByTestId("fx-intensity")).toHaveAttribute("aria-label", "روشنایی");
    await expect(page.getByTestId("fx-toggle")).toHaveAttribute("aria-label", "پس‌زمینه نئونی متحرک");
    await expect(page.getByTestId("style-quantum")).toContainText("کوانتوم");
    await expect(page.getByTestId("fx-intensity").locator("xpath=following-sibling::output")).toHaveText("۷۰");
  });

  test("switches keep their knob inside the track in RTL and LTR, on and off", async ({ page }) => {
    const inside = async () => {
      const sw = page.getByTestId("fx-tilt");
      const r = await sw.evaluate((el) => {
        const a = el.getBoundingClientRect(), t = el.firstElementChild!.getBoundingClientRect();
        return { inside: t.left >= a.left && t.right <= a.right, side: t.left + t.width / 2 < a.left + a.width / 2 ? "left" : "right" };
      });
      expect(r.inside).toBe(true);
      return r.side;
    };
    for (const [path, onSide, dir] of [["/fa/app/settings?tab=appearance", "left", "rtl"], ["/app/settings?tab=appearance", "right", "ltr"]] as const) {
      await page.context().clearCookies(); // the locale cookie from the Persian visit would send "/app" back to /fa
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("dir", dir);
      await expect(page.getByTestId("fx-tilt")).toHaveAttribute("data-state", "checked");
      await expect.poll(inside).toBe(onSide);
      await clickUntil(page, "fx-tilt", () => expect(page.getByTestId("fx-tilt")).toHaveAttribute("data-state", "unchecked", { timeout: 1000 }));
      await expect.poll(inside).toBe(onSide === "left" ? "right" : "left");
      await page.evaluate(() => localStorage.removeItem("ozran.prefs"));
    }
  });

  test.describe("with animations allowed", () => {
    test.use({ reducedMotion: "no-preference" });

    test("draws continuously when animations are on, and a single still frame when they are off", async ({ page }) => {
      await prefs(page, { fxQuality: "low" });
      await page.goto("/faq");
      test.skip(!(await hasWebGL(page)), "this browser has no WebGL at all");
      await expect(field(page)).toHaveAttribute("data-state", "running");
      await expect(page.locator("html")).toHaveAttribute("data-fx-state", "running");
      // Off in Settings: no animation loop is left (the field draws one still frame).
      await page.evaluate(() => {
        const p = JSON.parse(localStorage.getItem("ozran.prefs") ?? "{}");
        localStorage.setItem("ozran.prefs", JSON.stringify({ ...p, motion: "off" }));
      });
      await page.reload();
      await expect(field(page)).toHaveAttribute("data-state", "static");
    });

    test("speed 0 also stops the loop", async ({ page }) => {
      await prefs(page, { fxQuality: "low", fxSpeed: 0 });
      await page.goto("/faq");
      test.skip(!(await hasWebGL(page)), "this browser has no WebGL at all");
      await expect(field(page)).toHaveAttribute("data-state", "static");
    });

    test("auto quality refuses software rendering instead of burning the CPU", async ({ page }) => {
      await page.goto("/faq");
      const renderer = await page.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl");
        if (!gl) return null;
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      });
      test.skip(!renderer || !/swiftshader|llvmpipe|softpipe|software/i.test(renderer), `needs a software renderer (got ${renderer})`);
      await expect(field(page)).toHaveAttribute("data-state", "software");
      await page.goto("/app/settings?tab=appearance");
      await expect(page.getByTestId("fx-note")).toBeVisible();
      // Choosing a quality by hand turns it on anyway, and back to auto pauses it again (same page, no reload).
      await clickUntil(page, "fx-quality-low", () => expect(field(page)).toHaveAttribute("data-state", "running", { timeout: 3000 }));
      await expect(page.getByTestId("fx-note")).toHaveCount(0);
      await page.getByTestId("fx-quality-auto").click();
      await expect(field(page)).toHaveAttribute("data-state", "software");
    });

    test("3D tilt: a clickable card leans toward the mouse, and not when the setting is off", async ({ page, isMobile }) => {
      test.skip(!!isMobile, "hover only");
      await page.goto("/app");
      const card = page.locator("main a.card").first();
      await expect(card).toBeVisible();
      // The tilt reacts to pointer moves; moves made before the page is interactive are not seen, so keep moving.
      await hoverUntil(page, card, () => expect(card).toHaveAttribute("data-tilt", "", { timeout: 500 }));
      const ry = parseFloat(await card.evaluate((el) => el.style.getPropertyValue("--tilt-ry")));
      expect(ry).toBeGreaterThan(2);
      await expect.poll(() => card.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");

      await page.evaluate(() => {
        const p = JSON.parse(localStorage.getItem("ozran.prefs") ?? "{}");
        localStorage.setItem("ozran.prefs", JSON.stringify({ ...p, tilt3d: false }));
      });
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-tilt", "off");
      const again = page.locator("main a.card").first();
      await hoverUntil(page, again, () => expect(again).toHaveAttribute("data-lit", "", { timeout: 500 }));
      await expect(again).not.toHaveAttribute("data-tilt", "");
    });
  });

  // Phones: the owner saw lag and still animations on a phone (2026-12-18). Measured on an emulated phone, frosted
  // glass over the moving background and the hero core were the largest costs; these tests pin the fixes.
  test.describe("on a phone", () => {
    test.use({ reducedMotion: "no-preference" });
    test("panels are solid, the backdrop is not fixed, the headline and ring stop repainting; desktops keep the glass", async ({ page, browser, browserName, baseURL }) => {
      test.skip(browserName !== "chromium", "touch-screen media queries are emulated in Chromium here");
      const styles = (p: Page) => p.evaluate(() => {
        const card = document.querySelector("main .card")!;
        const metal = document.querySelector(".text-metal");
        const ring = document.querySelector(".glow-ring");
        return {
          blur: getComputedStyle(card).backdropFilter,
          attach: getComputedStyle(document.body).backgroundAttachment,
          shimmer: metal ? getComputedStyle(metal).animationName : "none",
          ring: ring ? getComputedStyle(ring, "::after").animationName : "none",
        };
      });
      const { ctx, page: phone } = await phonePage(browser, baseURL, {}, "no-preference");
      await phone.goto("/");
      await expect(phone.locator("main .card").first()).toBeVisible();
      const st = await styles(phone);
      expect(st).toMatchObject({ blur: "none", shimmer: "none", ring: "none" });
      expect(st.attach).not.toContain("fixed");
      await ctx.close();

      await page.goto("/");
      await expect(page.locator("main .card").first()).toBeVisible();
      expect((await styles(page)).blur).toContain("blur");
    });

    test("the background pauses while the page scrolls and carries on afterwards (desktops keep drawing)", async ({ page, browser, browserName, baseURL }) => {
      test.skip(browserName !== "chromium", "touch-screen emulation is Chromium-only here");
      const { ctx, page: phone } = await phonePage(browser, baseURL, { fxQuality: "low" }, "no-preference");
      await phone.goto("/faq");
      test.skip(!(await hasWebGL(phone)), "this browser has no WebGL at all");
      await expect(field(phone)).toHaveAttribute("data-state", "running");
      expect(await drawsDuring(phone, 1000, false)).toBeGreaterThan(5);
      expect(await drawsDuring(phone, 1200, true)).toBeLessThanOrEqual(3);
      await phone.waitForTimeout(400);
      expect(await drawsDuring(phone, 1000, false)).toBeGreaterThan(5);
      await ctx.close();

      await page.addInitScript(countDraws);
      await prefs(page, { fxQuality: "low" });
      await page.setViewportSize({ width: 1280, height: 600 });
      await page.goto("/faq");
      await expect(field(page)).toHaveAttribute("data-state", "running");
      expect(await drawsDuring(page, 1200, true)).toBeGreaterThan(5);
    });
  });

  test("a device that asks for reduced motion: still by default, and \"keep moving\" in Settings makes it move", async ({ page }) => {
    // The default test setup is a reduced-motion device.
    await prefs(page, { fxQuality: "low" });
    await page.goto("/app/settings?tab=appearance");
    test.skip(!(await hasWebGL(page)), "this browser has no WebGL at all");
    await expect(field(page)).toHaveAttribute("data-state", "static");
    await expect(page.getByTestId("fx-note")).toBeVisible();
    await expect(page.getByTestId("fx-force-motion")).toHaveAttribute("aria-checked", "false");
    await clickUntil(page, "fx-force-motion", () => expect(field(page)).toHaveAttribute("data-state", "running", { timeout: 3000 }));
    await expect(page.getByTestId("fx-note")).toHaveCount(0);
    await page.reload();
    await expect(field(page)).toHaveAttribute("data-state", "running");
  });

  test("a reduced-motion device holds every animation still by default", async ({ page }) => {
    await page.goto("/app/settings?tab=appearance");
    await expect(page.getByTestId("fx-force-motion")).toBeVisible();
    const p = await motionProbe(page);
    expect(p).toMatchObject(STILL);
    expect(p.pop).not.toBe("0.32s");
    expect(await revealed(page)).toBe(0);
  });

  test("\"keep moving\" brings back every animation, even with the background off; at once and after a reload", async ({ page }) => {
    await prefs(page, { fx: false });
    // Every value <html data-force-motion> takes while the page loads (the boot script, then React).
    await page.addInitScript(() => {
      const w = window as unknown as { __force: (string | null)[] };
      w.__force = [];
      // oldValue keeps values that were replaced before the observer's callback ran.
      new MutationObserver((rs) => { for (const r of rs) w.__force.push(r.oldValue); })
        .observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["data-force-motion"] });
    });
    // DIAG (temporary, diagnostic branch only): record reveal class changes, removals, scrolls and loads.
    await page.addInitScript(() => {
      const w = window as unknown as { __rv: unknown[]; __t0: number };
      w.__rv = []; w.__t0 = performance.now();
      const loads = Number(sessionStorage.getItem("diag-loads") ?? "0") + 1; sessionStorage.setItem("diag-loads", String(loads));
      const t = () => Math.round(performance.now() - w.__t0);
      const id = (el: Element) => el.getAttribute("data-testid") ?? el.querySelector("[data-testid]")?.getAttribute("data-testid") ?? el.tagName;
      const fiber = (el: Element) => Object.keys(el).some((k) => k.startsWith("__reactFiber"));
      w.__rv.push({ t: t(), ev: "load", loads, scrollY, rs: document.readyState });
      new MutationObserver((rs) => {
        for (const r of rs) {
          if (r.type === "attributes") {
            const el = r.target as HTMLElement; const now = el.className.toString();
            const a = (r.oldValue ?? "").split(" ").filter((c) => c.startsWith("rv-")).join(); const b = now.split(" ").filter((c) => c.startsWith("rv-")).join();
            if (a !== b) w.__rv.push({ t: t(), ev: "cls", id: id(el), from: a, to: b, fiber: fiber(el), top: Math.round(el.getBoundingClientRect().top), sy: Math.round(scrollY) });
          } else {
            for (const n of r.removedNodes) if (n instanceof Element && (n.matches(".rv-pending,.rv-in,.rv-done") || n.querySelector(".rv-pending,.rv-in,.rv-done"))) w.__rv.push({ t: t(), ev: "removed", id: id(n) });
            for (const n of r.addedNodes) if (n instanceof Element && n.closest("main") && n.querySelector?.(".card")) w.__rv.push({ t: t(), ev: "added", id: id(n), cards: n.querySelectorAll(".card").length });
          }
        }
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ["class"] });
      addEventListener("scroll", () => w.__rv.push({ t: t(), ev: "scroll", sy: Math.round(scrollY) }), { capture: true, passive: true });
      addEventListener("DOMContentLoaded", () => w.__rv.push({ t: t(), ev: "dcl", sy: Math.round(scrollY) }));
      addEventListener("load", () => w.__rv.push({ t: t(), ev: "onload", sy: Math.round(scrollY) }));
    });
    const consoleLines: string[] = [];
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") consoleLines.push(`${m.type()}: ${m.text().slice(0, 160)}`); });
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) consoleLines.push(`nav: ${f.url()}`); });
    await page.goto("/app/settings?tab=appearance");
    expect(await motionProbe(page)).toMatchObject(STILL);
    await clickUntil(page, "fx-force-motion", () => expect(page.locator("html")).toHaveAttribute("data-force-motion", "on", { timeout: 3000 }));
    await expect(page.getByTestId("fx-force-motion")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("fx-note")).toHaveCount(0);
    const moving = { force: "on", ticker: "tickerMove", pop: "0.32s" };
    const live = await motionProbe(page);
    expect(live).toMatchObject(moving);
    expect(live.ping).not.toBe("none");

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.reload();
    await expect(page.getByTestId("fx-force-motion")).toHaveAttribute("aria-checked", "true");
    const after = await motionProbe(page);
    expect(after).toMatchObject(moving);
    expect(after.ping).not.toBe("none");
    // The scroll reveal runs again for cards below the first screen.
    const diag = () => page.evaluate(() => {
      const BASE = "main .card, main section, main [data-reveal]";
      return {
        sy: scrollY, ih: innerHeight, rs: document.readyState, html: { ...document.documentElement.dataset },
        prefs: localStorage.getItem("ozran.prefs"), rm: matchMedia("(prefers-reduced-motion: reduce)").matches, css: CSS.supports("animation-timeline: view()"),
        cands: [...document.querySelectorAll<HTMLElement>(BASE)].map((el) => ({ id: el.getAttribute("data-testid") ?? el.querySelector("[data-testid]")?.getAttribute("data-testid") ?? el.tagName, cls: el.className.toString().slice(0, 50), top: Math.round(el.getBoundingClientRect().top), h: Math.round(el.getBoundingClientRect().height), fiber: Object.keys(el).some((k) => k.startsWith("__reactFiber")) })),
        rv: (window as unknown as { __rv: unknown[] }).__rv,
      };
    });
    try {
      await expect.poll(() => revealed(page)).toBeGreaterThan(0);
      const d = await diag();
      console.log("DIAG-OK " + JSON.stringify({ sy: d.sy, cands: d.cands.map((c) => `${c.id}:${c.top}:${c.cls}`), rv: d.rv.filter((e) => (e as { ev: string }).ev !== "scroll").slice(0, 12) }));
    } catch (e) {
      throw new Error("DIAG-FAIL " + JSON.stringify({ ...(await diag()), console: consoleLines.slice(-12) }) + "\n" + String(e));
    }
    // Loading never passed through "off" (that would stop every animation for a frame).
    const seen = await page.evaluate(() => [...(window as unknown as { __force: (string | null)[] }).__force, document.documentElement.dataset.forceMotion]);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain("off");

    await clickUntil(page, "fx-force-motion", () => expect(page.locator("html")).toHaveAttribute("data-force-motion", "off", { timeout: 3000 }));
    expect(await motionProbe(page)).toMatchObject(STILL);
  });

  test.describe("the \"keep moving\" switch", () => {
    test.use({ reducedMotion: "no-preference" });
    test("is not shown on a device that does not ask for reduced motion", async ({ page }) => {
      await page.goto("/app/settings?tab=appearance");
      await expect(page.getByTestId("fx-card")).toBeVisible();
      await expect(page.getByTestId("fx-tilt")).toBeVisible();
      await expect(page.getByTestId("fx-force-motion")).toHaveCount(0);
    });

    test("and animations run there as before, with the switch never touched", async ({ page }) => {
      await page.goto("/app/settings?tab=appearance");
      await expect(page.getByTestId("fx-card")).toBeVisible();
      const p = await motionProbe(page);
      expect(p).toMatchObject({ force: "off", ticker: "tickerMove", pop: "0.32s" });
      expect(p.ping).not.toBe("none");
    });
  });
});
