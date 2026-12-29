import { expect, test } from "@playwright/test";

// On a phone the channel could only be found at the end of the menu drawer. A guest must see it on the first app page.
test("the overview shows the official Telegram channel on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const locale of ["fa", "en"]) {
    await page.goto(`/${locale}/app`);
    const card = page.getByTestId("overview-telegram");
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("href", "https://t.me/OZRANOfficial");
    await expect(card).toHaveAttribute("rel", /noopener/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
