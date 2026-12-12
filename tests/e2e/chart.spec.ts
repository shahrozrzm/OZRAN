import { expect, test } from "@playwright/test";

const MINT = "So11111111111111111111111111111111111111112";

test("a rate-limited chart shows a retrying state, then recovers when the provider answers", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/market/chart/**", async (route) => {
    calls++;
    if (calls === 1) {
      await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "UPSTREAM_ERROR", message: "geckoterminal is unavailable (rate limited)" } }) });
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const candles = Array.from({ length: 30 }, (_, i) => ({ time: now - (30 - i) * 3600, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 }));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { provider: "geckoterminal", timeframe: "1h", candles, supported: ["1h", "1d"] } }) });
  });
  await page.clock.install();
  await page.goto(`/en/app/market/${MINT}`);
  await expect(page.getByTestId("chart-retrying")).toBeVisible({ timeout: 30_000 });
  await page.clock.runFor(11_000);
  await expect(page.getByTestId("chart-retrying")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("chart-failed")).toHaveCount(0);
  expect(calls).toBeGreaterThanOrEqual(2);
});
