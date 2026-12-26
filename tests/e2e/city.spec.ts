import { expect, test, type Page } from "@playwright/test";

/**
 * The home page's city. CI browsers draw WebGL in software, which "auto" refuses on purpose, so most tests here see the
 * light version; tests of the drawn city pick a quality by hand and skip where the browser has no WebGL 2.
 */
const city = (page: Page) => page.getByTestId("city");
const prefs = (page: Page, p: Record<string, unknown>) => page.addInitScript((v) => localStorage.setItem("ozran.prefs", JSON.stringify(v)), p);
const settled = (page: Page) => expect(city(page)).not.toHaveAttribute("data-mode", "loading", { timeout: 20_000 });
/** Scrolls so chapter `i` stands at the bottom of the screen. */
const goTo = (page: Page, i: number) => page.evaluate((i) => {
  const box = document.querySelectorAll("[data-chapter]")[i].getBoundingClientRect();
  window.scrollTo({ top: window.scrollY + box.bottom - window.innerHeight, behavior: "instant" });
}, i);
const LINKS = [/\/app$/, /\/app\/create$/, /\/app\/launchpad$/, /\/app\/market$/, /\/app\/vaults$/];

test.describe("home page city", () => {
  for (const path of ["/", "/fa"]) {
    test(`${path}: scrolling visits every stop, with its own words and a working link`, async ({ page }) => {
      await page.goto(path);
      await settled(page);
      const chapters = page.locator("[data-chapter]");
      await expect(chapters).toHaveCount(5);
      for (let i = 0; i < 5; i++) {
        await goTo(page, i);
        await expect(city(page)).toHaveAttribute("data-stop", String(i));
        await expect(city(page)).toHaveAttribute("data-tone", i === 3 ? "night" : "day");
        const text = chapters.nth(i).locator("> *");
        await expect(text).toHaveCSS("opacity", "1");
        const link = text.locator("a").first();
        await expect(link).toHaveAttribute("href", LINKS[i]);
        // Nothing lies over the link.
        await expect.poll(() => link.evaluate((a) => { const b = a.getBoundingClientRect(); return a.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); })).toBe(true);
        await expect(chapters.nth((i + 1) % 5).locator("> *")).toBeHidden();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }

  test("the words are in the server's HTML and the picture is hidden from screen readers", async ({ page, request }) => {
    const html = await (await request.get("/en")).text();
    for (const w of ["BUILD.", "LAUNCH.", "ANALYZE.", "MANAGE."]) expect(html).toContain(w);
    await page.goto("/en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/BUILD\.\s*LAUNCH\.\s*ANALYZE\.\s*MANAGE\./);
    await expect(city(page).locator(".city-stage")).toHaveAttribute("aria-hidden", "true");
  });

  test("a device without WebGL gets the light version", async ({ page }) => {
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await page.goto("/");
    await expect(city(page)).toHaveAttribute("data-mode", "light");
    await expect(page.locator(".city-shape[data-on]")).toHaveCount(1);
    await goTo(page, 2);
    await expect(page.locator(".city-shape").nth(2)).toHaveAttribute("data-on", "true");
  });

  test("effects off in Settings means no canvas; the words stay", async ({ page }) => {
    await prefs(page, { fx: false });
    await page.goto("/");
    await expect(city(page)).toHaveAttribute("data-mode", "light");
    await expect(page.locator(".city-canvas")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("the app button in the header is on the screen at every width, in every language", async ({ page }) => {
    test.setTimeout(90_000);
    const bad: string[] = [];
    for (const l of ["en", "fa", "ar", "es", "fr", "ru", "zh"]) {
      await page.goto(`/${l}/faq`);
      for (const width of [640, 768, 1023, 1024, 1279, 1280, 1440, 1536]) {
        await page.setViewportSize({ width, height: 700 });
        const out = await page.locator('header a[href$="/app"]').first().evaluate((a) => { const b = a.getBoundingClientRect(); return Math.max(b.right - innerWidth, -b.left); });
        if (out > 0) bad.push(`${l} ${width}: ${Math.round(out)}px`);
      }
    }
    expect(bad).toEqual([]);
  });

  test.describe("drawn", () => {
    test.use({ reducedMotion: "no-preference" });
    /** Counts frames of the city (WebGL 2; the neon background uses WebGL 1). */
    const count = (page: Page) => page.addInitScript(() => {
      const w = window as unknown as { __city: number };
      w.__city = 0;
      const clear = WebGL2RenderingContext.prototype.clearColor;
      WebGL2RenderingContext.prototype.clearColor = function (...a) { w.__city++; return clear.apply(this, a); };
    });
    const frames = async (page: Page, ms: number) => {
      const n = () => page.evaluate(() => (window as unknown as { __city: number }).__city);
      const before = await n();
      await page.waitForTimeout(ms);
      return (await n()) - before;
    };
    const open = async (page: Page) => {
      await page.goto("/");
      test.skip(!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))), "this browser has no WebGL 2");
      await settled(page);
      test.skip((await city(page).getAttribute("data-mode")) !== "city", "this computer is too slow to draw it in software");
    };

    test("moves, stops with the button, and starts again", async ({ page }) => {
      await count(page);
      await prefs(page, { fxQuality: "low" });
      await open(page);
      // More than one: a picture that stands still draws none. Safari's engine without a GPU managed 3 a second in CI.
      expect(await frames(page, 1000)).toBeGreaterThan(1);
      await page.getByTestId("city-pause").click();
      await expect(city(page)).toHaveAttribute("data-moving", "false");
      await page.waitForTimeout(200);
      expect(await frames(page, 800)).toBe(0);
      await goTo(page, 1); // scrolling still moves the camera
      expect(await frames(page, 500)).toBeGreaterThan(0);
      await page.getByTestId("city-pause").click();
      expect(await frames(page, 1000)).toBeGreaterThan(1);
    });

    test("draws nothing once it is scrolled away, and a lost graphics context gives the light version", async ({ page }) => {
      await count(page);
      await prefs(page, { fxQuality: "low" });
      await open(page);
      await page.getByTestId("live-network").scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      expect(await frames(page, 800)).toBe(0);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.locator(".city-canvas").evaluate((c) => (c as HTMLCanvasElement).getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext());
      await expect(city(page)).toHaveAttribute("data-mode", "light");
      await expect(page.locator(".city-canvas")).toHaveCount(0);
    });
  });

  for (const keep of [false, true]) {
    test(`a device that asks for less motion ${keep ? "moves with \"keep moving\" on" : "gets a still picture and no pause button"}`, async ({ page }) => {
      await prefs(page, { fxQuality: "low", fxForceMotion: keep });
      await page.goto("/");
      await settled(page);
      await expect(city(page)).toHaveAttribute("data-moving", String(keep));
      await expect(page.getByTestId("city-pause")).toHaveCount(keep ? 1 : 0);
    });
  }
});
