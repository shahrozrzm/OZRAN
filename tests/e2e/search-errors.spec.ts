import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * BUG-019: when the market provider is busy (Jupiter's free tier answers 429, the API answers 502 UPSTREAM_ERROR),
 * token search must say so, in the reader's language. It must not look like "no results" or "no market data for this
 * mint", which would tell the user that a real token does not exist.
 *
 * The trade token picker (src/components/trade/token-select.tsx) is covered at the end. It is only reachable on Mainnet,
 * so those tests pick Mainnet in the browser, as the DCA test does; the local server has Mainnet switched on.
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
    // Look inside the palette only: the live price ticker on the page can list Bonk too.
    await expect(page.getByRole("dialog").getByText("Bonk", { exact: true })).toBeVisible();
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

test("market list appears by itself when the provider answers again", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/market/tokens?**", (r) => (r.request().url().includes("category=majors") || calls++ < 2 ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify(BUSY) }) : r.continue()));
  await page.route("**/api/market/tokens?category=top**", (r) => {
    if (r.request().url().includes("pageSize=6") || calls++ < 2) return r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify(BUSY) });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [], total: 0, page: 1, pageSize: 25, category: "top" } }) });
  });
  await page.goto("/app/market?category=top");
  await expect.poll(() => calls, { timeout: 20_000 }).toBeGreaterThan(2);
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
});

test.describe("trade token picker when the market provider fails (Mainnet only)", () => {
  const isDefaults = (u: URL) => u.pathname === "/api/market/tokens" && u.searchParams.get("category") === "verified" && u.searchParams.get("pageSize") === "30";
  const BONK = { id: MINT, chain: "solana", symbol: "BONK", name: "Bonk", decimals: 5, icon: null, verified: true, priceUsd: 0.00002 };
  async function openPicker(page: Page) {
    await page.addInitScript(() => localStorage.setItem("ozran.network", "mainnet"));
    await page.goto("/app/trade");
    await expect(async () => {
      await page.getByTestId("token-select").first().click();
      await expect(page.getByTestId("token-search")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
  }

  test("a pasted mint says the provider is busy, not that the mint has no market data", async ({ page }) => {
    const m = msgs("en");
    await page.route((u) => isDefaults(u), (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [] } }) }));
    const calls = await failSearch(page, BUSY);
    await openPicker(page);
    await page.getByTestId("token-search").fill(MINT);
    await expect.poll(calls).toBeGreaterThan(0);
    await expect(page.getByTestId("token-search-error")).toHaveText(m.errors.api.upstreamBusy.replace("{provider}", "Jupiter"));
    await expect(page.getByText(m.trade.unknownMint)).toHaveCount(0);
    await expect(page.getByText(m.trade.noResults, { exact: true })).toHaveCount(0);
  });

  test("the message clears once a search works again (fa)", async ({ page }) => {
    const m = msgs("fa");
    let fail = true;
    await page.route((u) => isDefaults(u), (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [] } }) }));
    await page.route("**/api/market/search?**", (r) => fail
      ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify(DOWN) })
      : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [BONK] } }) }));
    await page.addInitScript(() => localStorage.setItem("ozran.network", "mainnet"));
    await page.goto("/fa/app/trade");
    await expect(async () => {
      await page.getByTestId("token-select").first().click();
      await expect(page.getByTestId("token-search")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await page.getByTestId("token-search").fill("bonk");
    await expect(page.getByTestId("token-search-error")).toHaveText(m.errors.api.upstream.replace("{provider}", "Jupiter"));
    fail = false;
    await page.getByTestId("token-search").fill("bonk2");
    await expect(page.getByRole("option").filter({ hasText: "BONK" })).toBeVisible();
    await expect(page.getByTestId("token-search-error")).toHaveCount(0);
  });

  test("a failed default list shows the error and a retry, not an endless loading list", async ({ page }) => {
    const m = msgs("en");
    let fail = true;
    await page.route((u) => isDefaults(u), (r) => fail
      ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify(BUSY) })
      : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [BONK] } }) }));
    await openPicker(page);
    const err = page.getByTestId("token-list-error");
    await expect(err).toContainText(m.errors.api.upstreamBusy.replace("{provider}", "Jupiter"));
    fail = false;
    await err.getByRole("button", { name: m.common.retry }).click();
    await expect(page.getByRole("option").filter({ hasText: "BONK" })).toBeVisible();
    await expect(err).toHaveCount(0);
  });
});
