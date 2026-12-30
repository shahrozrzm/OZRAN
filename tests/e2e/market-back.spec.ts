import { expect, test } from "@playwright/test";

// BUG-160: opening a token and going back showed page 1 again, without the search or filters, at another place.
const token = (i: number) => ({ id: `So${String(i).padStart(3, "z")}11111111111111111111111111111111111112`, symbol: `T${i}`, name: `Token ${i}`, icon: null, priceUsd: 1, change1h: 0, change24h: 0, volume24h: 1, liquidity: 1, marketCap: 1, fdv: 1, holders: 1, verified: true, rank: i, source: "jupiter" });
const mover = (symbol: string, change24h: number) => ({ id: token(1).id, symbol, icon: null, change24h });
const summary = { count: 100, gainers: 54, losers: 46, unknownChange: 0, medianChange24h: 0.6, totalVolume24h: 341_497_135, volumeReported: 100, topGainer: mover("UP", 120), topLoser: mover("DOWN", -72) };

test("going back from a token returns to the same page, filter and place of the market list", async ({ page }) => {
  await page.route("**/api/market/tokens?*", async (route) => {
    const p = Number(new URL(route.request().url()).searchParams.get("page") ?? 1);
    await new Promise((r) => setTimeout(r, 300));
    await route.fulfill({ json: { ok: true, data: { items: Array.from({ length: 25 }, (_, i) => token((p - 1) * 25 + i + 1)), total: 100, summary, page: p, pageSize: 25, degraded: false, fetchedAt: new Date().toISOString() } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/market");
  await page.getByRole("radio", { name: "Gainers", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("2 / 4")).toBeVisible();
  const row = page.locator("main li a[href*='/app/market/']").filter({ hasText: "T41" });
  await expect(row).toBeVisible();
  await row.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  const top = () => row.evaluate((e) => e.getBoundingClientRect().top);
  const before = await top();
  await row.click();
  await expect(page).toHaveURL(/\/app\/market\/So/);
  await page.goBack();
  await expect(page.getByText("2 / 4")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Gainers", exact: true })).toBeChecked();
  await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThan(120);
  // Another filter starts at the first page.
  await page.getByRole("radio", { name: "Losers", exact: true }).click();
  await expect(page.getByText("1 / 4")).toBeVisible();
});
