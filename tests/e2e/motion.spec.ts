import { expect, test } from "@playwright/test";

/** Motion system: page transitions only on client navigation, and the Off / reduced-motion paths. */
test.describe("Motion", () => {
  // playwright.config.ts defaults to reduced motion; these tests need animations on (one test turns it back on itself).
  test.use({ reducedMotion: "no-preference" });
  test("first load paints without a page transition; client navigation animates", async ({ page }) => {
    await page.goto("/faq");
    const wrap = page.locator("main#main > [data-page-transition]");
    await expect(wrap).toHaveAttribute("data-page-transition", "none");
    await expect(wrap).not.toHaveClass(/page-enter/);
    // Client-side navigation through the header/footer link to the roadmap.
    await page.locator('a[href$="/roadmap"]').first().click();
    await expect(page).toHaveURL(/\/roadmap$/);
    await expect(page.locator("main#main > [data-page-transition]")).toHaveAttribute("data-page-transition", "enter");
    await expect(page.getByTestId("roadmap-item").first()).toBeVisible();
  });

  test("the Off setting leaves no running animations", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("ozran.prefs", JSON.stringify({ motion: "off" })));
    await page.goto("/roadmap");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(300);
    const longRunning = await page.evaluate(() =>
      document.getAnimations().filter((a) => {
        if (a.playState !== "running") return false;
        const scrollDriven = !(a.timeline instanceof DocumentTimeline);
        return scrollDriven || Number(a.effect?.getComputedTiming().duration) > 1;
      }).length,
    );
    expect(longRunning).toBe(0);
    // Items far down the list are fully visible (not stuck mid-reveal).
    const last = page.getByTestId("roadmap-item").last();
    await last.scrollIntoViewIfNeeded();
    expect(Number(await last.evaluate((el) => getComputedStyle(el).opacity))).toBe(1);
  });

  test("OS reduced motion: no scroll reveal and no page transition animation", async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto("/roadmap");
    const name = await page.getByTestId("roadmap-item").last().evaluate((el) => getComputedStyle(el).animationName);
    expect(name).toBe("none");
    await ctx.close();
  });

  test("site-wide scroll reveal: below-the-fold blocks start hidden and all end visible", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, reducedMotion: "no-preference" });
    const page = await ctx.newPage();
    await page.goto("/legal/terms");
    await expect.poll(() => page.locator("main .rv-pending").count()).toBeGreaterThan(0);
    // Nothing on the first screen is hidden.
    const onScreenHidden = await page.evaluate(() => [...document.querySelectorAll("main .rv-pending")].filter((el) => el.getBoundingClientRect().top < innerHeight * 0.9).length);
    expect(onScreenHidden).toBe(0);
    for (let i = 0; i < 40; i++) await page.evaluate(() => window.scrollBy(0, innerHeight * 0.7));
    await expect.poll(() => page.locator("main .rv-pending, main .rv-in").count(), { timeout: 5000 }).toBe(0);
    const faded = await page.evaluate(() => [...document.querySelectorAll("main section, main .card")].filter((el) => Number(getComputedStyle(el).opacity) < 0.99).length);
    expect(faded).toBe(0);
    await ctx.close();
  });

  test("site-wide scroll reveal does nothing when animations are off", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, reducedMotion: "no-preference" });
    const page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem("ozran.prefs", JSON.stringify({ motion: "off" })));
    await page.goto("/legal/terms");
    await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
    await page.waitForTimeout(500);
    expect(await page.locator("main .rv-pending").count()).toBe(0);
    await ctx.close();
  });

  for (const locale of ["fa", "ar"]) {
    test(`no horizontal overflow at 360px in ${locale} with animations on`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, reducedMotion: "no-preference" });
      const page = await ctx.newPage();
      for (const path of ["", "/roadmap", "/faq"]) {
        await page.goto(`/${locale}${path}`);
        await page.evaluate(() => window.scrollTo(0, 1500)); // mobile WebKit has no mouse wheel
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${locale}${path}`).toBeLessThanOrEqual(1);
      }
      await ctx.close();
    });
  }
});
