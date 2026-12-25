import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

/** What people see when one request fails while the page itself is fine (BUG-031, BUG-032). */
test.use({ serviceWorkers: "block" });

const refused = { status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "INTERNAL", message: "Unexpected server error" } }) };
const failed = (page: Page) => page.getByText("Unexpected server error").first();

test("a refresh that fails leaves the market list on screen and says that it failed", async ({ page }) => {
  let down = false;
  const token = { id: "So11111111111111111111111111111111111111112", symbol: "TSTA", name: "Test A", icon: null, priceUsd: 1.5, change24h: 1, marketCap: 1e6, volume24h: 1e5, liquidity: 1e5, tags: [], verified: true };
  await page.route("**/api/market/tokens?*", (r) => down ? r.fulfill(refused)
    : r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [token], total: 1, page: 1, pageSize: 50, fetchedAt: new Date().toISOString() } }) }));
  await page.goto("/en/app/market");
  const row = page.getByRole("table").getByText("TSTA").first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  down = true;
  await page.getByRole("button", { name: "Refresh" }).first().click();
  await expect(failed(page)).toBeVisible();
  await expect(row).toBeVisible();
  // Another view that cannot be loaded is an error, not the old rows.
  await page.getByTestId("market-search").fill("zzz");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(row).toBeHidden();
});

test("the status page never shows old checks as the present state", async ({ page }) => {
  let down = false;
  await page.route("**/api/status", (r) => (down ? r.fulfill(refused) : r.continue()));
  await page.goto("/en/status");
  await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled({ timeout: 20_000 });
  down = true;
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
});

test.describe("signed in", () => {
  test.beforeEach(async ({ request, context, baseURL }) => { await signIn(request, context, baseURL!); });

  test("a setting that could not be saved goes back to what is saved", async ({ page }) => {
    await page.route("**/api/me/settings", (r) => (r.request().method() === "PATCH" ? r.fulfill(refused) : r.continue()));
    await page.goto("/en/app/settings?tab=notifications");
    const sw = page.getByRole("switch", { name: "Price alerts" });
    await expect(sw).toBeVisible({ timeout: 20_000 });
    const before = await sw.getAttribute("aria-checked");
    await sw.click();
    await expect(failed(page)).toBeVisible();
    await expect(sw).toHaveAttribute("aria-checked", before!);
  });

  test("settings that cannot be loaded say so instead of loading for ever", async ({ page }) => {
    await page.route("**/api/me/settings", (r) => r.fulfill(refused));
    await page.goto("/en/app/settings?tab=notifications");
    await expect(page.getByRole("main").getByRole("alert")).toBeVisible({ timeout: 20_000 });
  });

  test("ending the other sessions says when it did not work", async ({ page }) => {
    await page.route("**/api/me/sessions", (r) => (r.request().method() === "DELETE" ? r.fulfill(refused) : r.continue()));
    await page.goto("/en/app/settings?tab=security");
    await page.getByRole("button", { name: /other sessions|sign out others|end other/i }).click({ timeout: 20_000 });
    await expect(failed(page)).toBeVisible();
  });
});

test("the list of major assets credits CoinGecko with a link (CR-17)", async ({ page }) => {
  const token = { id: "bitcoin", symbol: "BTC", name: "Bitcoin", icon: null, priceUsd: 1.5, change24h: 1, marketCap: 1e6, volume24h: 1e5, liquidity: 1e5, tags: [], verified: true };
  await page.route("**/api/market/tokens?*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, data: { items: [token], total: 1, page: 1, pageSize: 50, fetchedAt: new Date().toISOString() } }) }));
  await page.goto("/en/app/market?category=majors");
  await expect(page.getByRole("link", { name: "CoinGecko" })).toHaveAttribute("href", "https://www.coingecko.com");
});
