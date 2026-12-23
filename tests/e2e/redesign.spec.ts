import { expect, test, type Page } from "@playwright/test";
import { signIn, sql } from "./helpers";

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const W = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

/** Provider answers are fixed here, so these tests check our screens and not a third party's uptime. */
async function market(page: Page) {
  const now = Math.floor(Date.now() / 1000);
  const ok = (data: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data }) });
  await page.route("**/api/market/chart/**", (r) => r.fulfill(ok({ provider: "geckoterminal", timeframe: "1h", supported: ["1h", "1d"], candles: Array.from({ length: 80 }, (_, i) => ({ time: now - (80 - i) * 3600, open: 1 + i, high: 3 + i, low: i, close: 2 + i, volume: 10 })) })));
  await page.route("**/api/market/trades/**", (r) => r.fulfill(ok({ pool: W, trades: [{ signature: "5".repeat(88), kind: "buy", amount: 12.5, usd: 3.5, wallet: W, time: new Date().toISOString() }] })));
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("trade page: market, chart, trades and the order form on one screen", async ({ page, isMobile }) => {
  await market(page);
  await page.goto("/app/trade");
  await expect(page.getByTestId("terminal")).toBeVisible();
  const row = page.getByTestId("terminal-list").getByRole("row").filter({ hasText: "12.5" });
  if (isMobile) {
    // A phone shows one part at a time, the order first.
    await expect(page.getByTestId("terminal-form")).toBeVisible();
    await expect(page.getByTestId("terminal-market")).toBeHidden();
    await page.getByTestId("terminal-chart").click();
    await expect(page.getByTestId("terminal-market").locator("canvas").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("terminal-form")).toBeHidden();
    await page.getByTestId("terminal-activity").click();
    await expect(row).toBeVisible();
  } else {
    for (const id of ["terminal-form", "terminal-market", "terminal-list"]) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId("terminal-market").locator("canvas").first()).toBeVisible({ timeout: 30_000 });
    await expect(row).toBeVisible();
    await expect(page.getByTestId("terminal-devnet")).toBeVisible(); // Mainnet prices next to a Devnet form are labelled
    const averages = page.getByTestId("chart-averages");
    await averages.click();
    await expect(averages).toHaveAttribute("aria-pressed", "true");
  }
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

test("trade page says so when the trades provider fails, and keeps the order form", async ({ page, isMobile }) => {
  await market(page);
  await page.route("**/api/market/trades/**", (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "UPSTREAM_ERROR", message: "geckoterminal is unavailable" } }) }));
  await page.goto("/app/trade");
  await expect(page.getByTestId("terminal-form")).toBeVisible();
  if (isMobile) await page.getByTestId("terminal-activity").click();
  await expect(page.getByTestId("terminal-list").getByRole("button", { name: "Retry" })).toBeVisible({ timeout: 15_000 });
});

test("token page lists recent trades with links to the explorer", async ({ page }) => {
  await market(page);
  await page.route(`**/api/market/trades/${JUP}`, (r) => r.fallback());
  await page.goto(`/app/market/${JUP}`);
  const card = page.getByTestId("token-trades");
  test.skip(!(await card.waitFor({ timeout: 30_000 }).then(() => true, () => false)), "live token data unavailable");
  await expect(card.locator('a[href*="/tx/"]').first()).toBeVisible();
});

test("dashboard: a visitor gets the steps, a member gets their own things first", async ({ page, context, baseURL }) => {
  await page.goto("/app");
  await expect(page.getByTestId("getting-started")).toBeVisible();
  await expect(page.getByTestId("recent-transactions")).toHaveCount(0);
  const { address } = await signIn(page.request, context, baseURL!);
  const [{ id }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "Transaction" (id, "userId", network, signature, kind, status, wallet, "createdAt") VALUES ('e2e_dash_' || $1, $1, 'devnet', 'e2e_' || $1, 'vault_propose', 'PENDING', $2, now())`, [id, address]);
  await page.goto("/app");
  const recent = page.getByTestId("recent-transactions");
  await expect(recent).toContainText("Vault proposal");
  await expect(recent).toContainText("Pending"); // never shown as confirmed
  await expect(page.getByTestId("latest-notifications")).toBeVisible();
  await expect(page.getByTestId("my-activity")).toBeVisible();
  const mine = await recent.boundingBox(), pulse = await page.getByText("OZRAN Market Pulse").first().boundingBox();
  expect(mine!.y).toBeLessThan(pulse!.y);
});

test("navigation is grouped, in the sidebar and in the phone menu", async ({ page, isMobile }) => {
  await page.goto("/app");
  if (isMobile) await page.getByTestId("mobile-menu").click();
  const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  for (const g of ["Discover", "Create", "Trade and assets", "Help", "Account"]) await expect(nav.getByRole("group", { name: g })).toBeVisible();
  await expect(nav.getByRole("group", { name: "Account" }).getByRole("link", { name: "Admin Center" })).toHaveCount(0);
});

test("settings: sections open from the address, and Back returns", async ({ page, isMobile }) => {
  await page.goto("/app/settings?tab=appearance");
  const panel = page.getByRole("tabpanel");
  await expect(panel).toBeVisible();
  if (isMobile) await page.getByTestId("side-tabs-select").selectOption("language"); else await page.getByRole("tab", { name: "Language" }).click();
  await expect(page).toHaveURL(/tab=language/);
  await expect(panel).toContainText("Français");
  await page.goBack();
  await expect(page).toHaveURL(/tab=appearance/);
  await expect(panel).not.toContainText("Français");
});

test("tabbed content follows the reading direction in Persian and Arabic", async ({ page }) => {
  for (const l of ["fa", "ar"]) {
    await page.goto(`/${l}/app/settings?tab=appearance`);
    expect(await page.getByRole("tabpanel").evaluate((el) => getComputedStyle(el).direction), l).toBe("rtl");
    expect(await overflow(page), l).toBeLessThanOrEqual(1);
  }
});

test("documentation: search finds a guide section and says when nothing matches", async ({ page }) => {
  await page.goto("/docs");
  const box = page.getByTestId("help-search");
  await box.fill("slippage");
  const hit = page.getByTestId("help-results").getByRole("link").first();
  await expect(hit).toBeVisible();
  await box.fill("zzzzqq");
  await expect(page.getByTestId("help-results")).toContainText("Nothing matches");
  await box.fill("slippage");
  await hit.click();
  await expect(page).toHaveURL(/\/docs\/[a-z-]+#/);
});

test("support: guides without an account, tickets behind sign-in", async ({ page }) => {
  await page.goto("/app/support");
  await expect(page.getByTestId("help-guides").getByRole("link")).toHaveCount(11);
  await expect(page.getByTestId("auth-gate")).toBeVisible();
  await expect(page.getByTestId("support-new")).toHaveCount(0);
});

test("my tokens: totals, address, explorer link and actions", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const [{ id }] = await sql<{ id: string }>(`SELECT "userId" AS id FROM "Wallet" WHERE address = $1`, [address]);
  await sql(`INSERT INTO "Token" (id, mint, network, program, decimals, name, symbol, "creatorId", "creatorWallet", "createSignature", "verifiedAt") VALUES ('e2e_my_' || $1, $2, 'devnet', 'SPL_TOKEN', 6, 'E2E Mine', 'E2EM', $1, $2, 'sig', now())`, [id, address]);
  await page.goto("/app/tokens");
  const card = page.getByTestId("my-token");
  await expect(card).toContainText("E2E Mine");
  await expect(card.getByRole("link", { name: "Manage" })).toHaveAttribute("href", new RegExp(`/app/tokens/e2e_my_${id}$`));
  await expect(card.getByRole("link", { name: "Open in explorer" })).toHaveAttribute("href", /cluster=devnet/);
  await expect(page.getByTestId("token-stats")).toContainText("1");
  await sql(`DELETE FROM "Token" WHERE id = 'e2e_my_' || $1`, [id]);
});
