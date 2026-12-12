import { expect, test } from "@playwright/test";

test.describe("launch readiness", () => {
  test("robots.txt keeps the private app out of search and points at the sitemap", async ({ request }) => {
    const r = await request.get("/robots.txt");
    expect(r.ok()).toBe(true);
    const body = await r.text();
    expect(body).toMatch(/Disallow: \/app/);
    expect(body).toMatch(/Disallow: \/api\//);
    expect(body).toMatch(/Sitemap: .*\/sitemap\.xml/);
  });

  test("sitemap lists public pages in every language", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    for (const p of ["/about", "/zh/faq", "/es/docs", "/ar/legal/terms"]) expect(xml).toContain(p);
    expect(xml).not.toContain("/app/");
  });

  test("unknown paths get a localized 404 page", async ({ page }) => {
    const res = await page.goto("/es/no-existe");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Página no encontrada" })).toBeVisible();
  });

  test("the app is marked noindex", async ({ page }) => {
    await page.goto("/app/market");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("visual style can be switched and survives a reload", async ({ page }) => {
    await page.goto("/app/settings?tab=appearance");
    await page.getByTestId("style-cyber").click();
    await expect(page.locator("html")).toHaveAttribute("data-style", "cyber");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-style", "cyber");
    await page.getByTestId("style-minimal").click();
    await expect(page.locator("html")).toHaveAttribute("data-style", "minimal");
  });

  test("market page offers table, cards and heatmap views", async ({ page }) => {
    await page.goto("/app/market");
    // The switch is in the server HTML before React attaches its handler; a click that lands earlier is lost, so repeat
    // the click (same assertion) until the page is interactive.
    await expect(async () => {
      await page.getByTestId("view-cards").click();
      await expect(page.getByTestId("view-cards")).toHaveAttribute("aria-checked", "true", { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await page.getByTestId("view-heatmap").click();
    await expect(page.getByTestId("view-heatmap")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("market-filters-toggle").click();
    await expect(page.getByTestId("market-filters")).toBeVisible();
  });
});

test("$OZRN page: pre-launch status, no mint shown, official channels, linked from home", async ({ page }) => {
  await page.goto("/ozrn");
  await expect(page.getByTestId("ozrn-status")).toHaveText(/Pre-launch/);
  await expect(page.getByTestId("ozrn-no-mint")).toBeVisible();
  await expect(page.getByRole("link", { name: "Follow on X", exact: true })).toHaveAttribute("href", "https://x.com/THEOZRAN");
  await expect(page.getByRole("link", { name: /Join Telegram/ }).first()).toHaveAttribute("href", "https://t.me/OZRANOfficial");
  await page.goto("/");
  await expect(page.getByTestId("ozrn-teaser")).toHaveAttribute("href", "/ozrn");
});
