import { expect, test } from "@playwright/test";

test.describe("public site", () => {
  test("landing page renders brand, tagline and official socials", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/No empty promises/i).first()).toBeVisible();
    await expect(page.locator('a[href="https://x.com/THEOZRAN"]').first()).toBeAttached();
    await expect(page.locator('a[href="https://t.me/OZRANOfficial"]').first()).toBeAttached();
  });

  for (const path of ["/about", "/docs", "/docs/token-creator", "/roadmap", "/faq", "/contact", "/fees", "/status", "/legal/terms", "/legal/privacy", "/legal/risk"]) {
    test(`${path} renders a heading`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBeLessThan(400);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    });
  }

  test("Arabic is right-to-left", async ({ page }) => {
    await page.goto("/ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  });

  test("unknown docs page is a 404", async ({ page }) => {
    const res = await page.goto("/docs/does-not-exist");
    expect(res?.status()).toBe(404);
  });
});
