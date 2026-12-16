import { expect, test } from "@playwright/test";

/** Motion system: page transitions only on client navigation, and the Off / reduced-motion paths. */
test.describe("Motion", () => {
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

  for (const locale of ["fa", "ar"]) {
    test(`no horizontal overflow at 360px in ${locale} with animations on`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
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
