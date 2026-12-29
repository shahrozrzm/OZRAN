import { expect, test } from "@playwright/test";

const MINT = "So11111111111111111111111111111111111111112";

test("a rate-limited chart shows a retrying state, then recovers when the provider answers", async ({ page }) => {
  test.setTimeout(150_000); // the WebKit job runs on the dev server, where the first compile of this page is slow
  // Fail every call until the retrying state has been seen. Counting calls is not enough: the dev server (WebKit job)
  // runs effects twice in React Strict Mode, so a second, successful call would hide the retrying state.
  let calls = 0;
  let healthy = false;
  await page.route("**/api/market/chart/**", async (route) => {
    calls++;
    if (!healthy) {
      await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "UPSTREAM_ERROR", message: "geckoterminal is unavailable (rate limited)" } }) });
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const candles = Array.from({ length: 30 }, (_, i) => ({ time: now - (30 - i) * 3600, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 }));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { provider: "geckoterminal", timeframe: "1h", candles, supported: ["1h", "1d"] } }) });
  });
  const firstChartCall = page.waitForRequest("**/api/market/chart/**", { timeout: 120_000 });
  await page.goto(`/en/app/market/${MINT}`);
  await firstChartCall;
  await expect(page.getByTestId("chart-retrying")).toBeVisible({ timeout: 15_000 });
  healthy = true;
  // The next quiet retry (10 s, then 20 s) gets a good answer.
  await expect(page.getByTestId("chart-retrying")).toHaveCount(0, { timeout: 45_000 });
  await expect(page.getByTestId("chart-failed")).toHaveCount(0);
  expect(calls).toBeGreaterThanOrEqual(2);
});

test("when the server is rate-limited, the browser fetches the same candles from GeckoTerminal directly", async ({ page }) => {
  test.setTimeout(150_000);
  const POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
  await page.route("**/api/market/chart/**", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ ok: true, data: { provider: "geckoterminal", timeframe: "1h", candles: [], supported: ["1h", "1d"], pool: POOL, clientFetch: true } }),
  }));
  let direct = 0;
  await page.route("https://api.geckoterminal.com/**", (route) => {
    direct++;
    const now = Math.floor(Date.now() / 1000);
    const list = Array.from({ length: 30 }, (_, i) => [now - (30 - i) * 3600, 100 + i, 102 + i, 99 + i, 101 + i, 1000]);
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ data: { attributes: { ohlcv_list: list } } }) });
  });
  await page.goto(`/en/app/market/${MINT}`);
  await expect.poll(() => direct, { timeout: 120_000 }).toBeGreaterThan(0);
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("chart-failed")).toHaveCount(0);
  await expect(page.getByText(/No chart data/)).toHaveCount(0);
});
