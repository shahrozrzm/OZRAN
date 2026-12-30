import { expect, test } from "@playwright/test";

// BUG-158: cards that appeared after loading pushed the page down (0.42 on a phone). Google calls up to 0.1 good.
test.skip(({ browserName }) => browserName !== "chromium", "only Chromium reports layout shifts");
for (const [path, width] of [["/app", 390], ["/app", 1280], ["/app/market", 390], ["/transparency", 1280], ["/security", 1280], ["/status", 390]] as const) {
  test(`${path} does not jump while it loads (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      const w = window as unknown as { shift: number };
      w.shift = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.shift += e.value; }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.1);
  });
}

test("the first steps are hidden while loading for somebody who was signed in here", async ({ page }) => {
  // The answer about the account never comes: the page stays in its loading state.
  await page.route("**/api/auth/session", () => {});
  await page.goto("/app");
  await expect(page.getByTestId("getting-started")).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.signed = "yes"; });
  await expect(page.getByTestId("getting-started")).toBeHidden();
});
