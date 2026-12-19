import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * BUG-019: when the market provider is busy (Jupiter's free tier answers 429, the API answers 502 UPSTREAM_ERROR),
 * token search must say so, in the reader's language. It must not look like "no results" or "no market data for this
 * mint", which would tell the user that a real token does not exist.
 *
 * The trade page token picker (src/components/trade/token-select.tsx) has the same problem, but it is only reachable on
 * Mainnet (Devnet shows "Switch to Mainnet" instead), so it is left as a recorded follow-up, not covered here.
 */
const BUSY = { ok: false, error: { code: "UPSTREAM_ERROR", message: "jupiter is unavailable (rate limited)", details: { provider: "jupiter" } } };
const DOWN = { ok: false, error: { code: "UPSTREAM_ERROR", message: "jupiter is unavailable (HTTP 503)", details: { provider: "jupiter" } } };
const msgs = (locale: string) => JSON.parse(readFileSync(`src/messages/${locale}.json`, "utf8"));
const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"; // a real mainnet mint, used in the faked search answer below

async function failSearch(page: Page, body: object) {
  let calls = 0;
  await page.route("**/api/market/search?**", (r) => { calls++; return r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify(body) }); });
  return () => calls;
}

test.describe("token search when the market provider fails (BUG-019)", () => {
  for (const locale of ["en", "fa"]) {
    test(`search palette says the provider is busy, not "no results" (${locale})`, async ({ page }) => {
      const m = msgs(locale);
      const calls = await failSearch(page, BUSY);
      await page.goto(locale === "en" ? "/app" : `/${locale}/app`);
      await expect(async () => {
        await page.getByTestId("open-search").click();
        await expect(page.getByTestId("search-input")).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 30_000 });
      await page.getByTestId("search-input").fill("zzqqx"); // matches no page name, so only the token search could list something
      await expect.poll(calls).toBeGreaterThan(0);
      const err = page.getByTestId("search-error");
      await expect(err).toBeVisible();
      await expect(err).toHaveText(m.errors.api.upstreamBusy.replace("{provider}", "Jupiter"));
      await expect(page.getByText(m.search.noResults, { exact: true })).toHaveCount(0);
    });
  }

  test("search palette clears the message once a search works again", async ({ page }) => {
    let fail = true;
    await page.route("**/api/market/search?**", (r) => fail
      ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify(DOWN) })
      : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [{ id: MINT, symbol: "BONK", name: "Bonk", icon: null, priceUsd: 0.00002 }] } }) }));
    await page.goto("/app");
    await expect(async () => {
      await page.getByTestId("open-search").click();
      await expect(page.getByTestId("search-input")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await page.getByTestId("search-input").fill("zzqqx");
    await expect(page.getByTestId("search-error")).toHaveText(msgs("en").errors.api.upstream.replace("{provider}", "Jupiter"));
    fail = false;
    await page.getByTestId("search-input").fill("zzqqxy");
    await expect(page.getByText("Bonk", { exact: true })).toBeVisible();
    await expect(page.getByTestId("search-error")).toHaveCount(0);
  });

  test("market list error card names the busy provider in the reader's language, not raw English (fa)", async ({ page }) => {
    const m = msgs("fa");
    await page.route("**/api/market/tokens?**", (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify(BUSY) }));
    await page.goto("/fa/app/market");
    const card = page.locator("main [role=alert]").filter({ hasText: m.common.errorTitle });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toContainText(m.errors.api.upstreamBusy.replace("{provider}", "Jupiter"));
    await expect(card).not.toContainText("rate limited");
  });
});
