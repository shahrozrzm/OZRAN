import { expect, test } from "@playwright/test";

const MINT = "So11111111111111111111111111111111111111112";
const POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";

test("trades: when every source refuses the site, the browser finds the pool and reads the trades itself (BUG-092)", async ({ page }) => {
  test.setTimeout(150_000);
  await page.route(`**/api/market/trades/**`, (r) => r.fulfill({ json: { ok: true, data: { pool: null, trades: [], clientFetch: true } } }));
  const asked: string[] = [];
  await page.route("https://api.geckoterminal.com/**", (r) => {
    const url = r.request().url();
    asked.push(url);
    // The first try of the trades is refused the way GeckoTerminal does it: 429 without a CORS header.
    if (url.includes("/trades") && asked.filter((u) => u.includes("/trades")).length === 1) return r.fulfill({ status: 429, body: "" });
    const json = url.includes("/trades") ? { data: [{ attributes: { tx_hash: "5".repeat(64), tx_from_address: POOL, kind: "buy", to_token_amount: "3", volume_in_usd: "6", block_timestamp: new Date().toISOString() } }] }
      : url.includes("/ohlcv/") ? { data: { attributes: { ohlcv_list: [] } } } : { data: [{ attributes: { address: POOL, reserve_in_usd: "5" } }] };
    return r.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`/en/app/market/${MINT}`);
  await expect(page.getByTestId("trades-table").locator("tbody tr")).toHaveCount(1, { timeout: 60_000 });
  expect(asked.some((u) => u.includes(`/tokens/${MINT}/pools`))).toBe(true);
  expect(asked.some((u) => u.includes(`/pools/${POOL}/trades`))).toBe(true);
});
