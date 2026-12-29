import { expect, test, type Page } from "@playwright/test";
import { installFakePhantom } from "./helpers";

// The development server neither minifies nor preloads, so sizes and preloading say nothing there (WebKit in CI uses it).
const DEV = !process.env.E2E_BASE_URL && !/start/.test(process.env.E2E_SERVER_COMMAND ?? "npm run dev");

/** All script text a page downloads until the network is quiet, and whether it asked for a session. */
async function visit(page: Page, path: string) {
  const bodies: Promise<string>[] = [];
  let session = false;
  page.on("response", (r) => { if (r.request().resourceType() === "script" && r.ok()) bodies.push(r.text().catch(() => "")); });
  page.on("request", (r) => { if (r.url().includes("/api/auth/session")) session = true; });
  await page.goto(path, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500); // scripts still starting may ask for more after the first quiet moment
  const text = await Promise.all(bodies);
  return { kb: Math.round(text.reduce((n, s) => n + s.length, 0) / 1024), web3: text.some((s) => s.includes("TransactionExpiredBlockheightExceededError")), session };
}

test.describe("page weight", () => {
  test.skip(DEV, "needs a production build");
  // Uncompressed. The limit is about 15% above the measured size
  // (docs/PERFORMANCE_REPORT.md). A page over it has usually gained an import that pulls in a large library: load that
  // part with next/dynamic instead of raising the number.
  const limit = 1200;
  for (const path of ["/en/about", "/en/docs", "/en/ozran", "/en"]) {
    test(`${path} loads no wallet code and asks for no session`, async ({ page }) => {
      const r = await visit(page, path);
      expect(r.web3, "Solana library downloaded").toBe(false);
      expect(r.session, "session requested").toBe(false);
      expect(r.kb).toBeGreaterThan(200); // the listener really saw the scripts
      expect(r.kb).toBeLessThan(limit);
    });
  }

  test("the app does load it (the check above can fail)", async ({ page }) => {
    // Waited for, not read once: on a busy computer the network is quiet for half a second while the page's scripts start.
    const asked = page.waitForRequest((r) => r.url().includes("/api/auth/session"), { timeout: 20_000 });
    const r = await visit(page, "/en/app");
    expect(r.web3).toBe(true);
    await asked;
  });
});

test("a list of tokens asks the server for a token page only when the visitor points at it", async ({ page }) => {
  test.skip(DEV, "needs a production build");
  const asked: string[] = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.searchParams.has("_rsc") && /\/app\/market\/./.test(u.pathname)) asked.push(u.pathname); });
  await page.route("**/api/market/tokens**", (r) => r.fulfill({ json: { ok: true, data: { items: ["aaa", "bbb"].map((id, i) => ({
    id, symbol: id.toUpperCase(), name: `Token ${id}`, icon: null, chain: "solana", rank: i + 1, priceUsd: 1, change1h: 0, change24h: 1, change7d: 0, marketCap: 1, fdv: 1, volume24h: 1, liquidity: 1, sparkline: [] })), total: 2 } } }));
  await page.goto("/en", { waitUntil: "networkidle" });
  const link = page.locator('a[href$="/app/market/bbb"]').first();
  await expect(link).toBeVisible();
  expect(asked).toEqual([]);
  await link.hover();
  await expect.poll(() => asked.some((p) => p.endsWith("/bbb"))).toBe(true);
  expect(asked.some((p) => p.endsWith("/aaa"))).toBe(false);
});

for (const [path, target] of [["/en", "/about"], ["/en/app", "/app/trade"], ["/en/app/launchpad", "/app/launchpad/new"]]) {
  test(`${path} preloads another page only when the visitor points at its link`, async ({ page }) => {
    test.skip(DEV, "needs a production build");
    const asked: string[] = [];
    page.on("request", (r) => { const u = new URL(r.url()); if (u.searchParams.has("_rsc")) asked.push(u.pathname); });
    await page.goto(path, { waitUntil: "load" });
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(1500);
    expect(asked).toEqual([]);
    await page.locator(`a[href$="${target}"]:visible`).last().hover();
    await expect.poll(() => asked.some((p) => p.endsWith(target))).toBe(true);
    expect(asked.filter((p) => !p.endsWith(target))).toEqual([]);
  });
}

test.describe("wallet on public pages", () => {
  test("connects from the home page and stays connected in the app and back", async ({ page, context }) => {
    const { address } = await installFakePhantom(context);
    const short = new RegExp(address.slice(0, 4));
    // Sign-in is limited to 20 a minute per address, and the whole suite signs in from one: this visitor has its own.
    await page.route("**/api/auth/wallet/**", (r) => r.continue({ headers: { ...r.request().headers(), "x-real-ip": "198.51.100.7" } }));
    await page.goto("/en");
    await page.getByTestId("connect-wallet").first().click();
    await page.getByTestId("wallet-picker").getByRole("button", { name: /phantom/i }).click();
    await expect(page.getByRole("button", { name: short }).first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await (await page.request.get("/api/auth/session")).json()).data.user?.wallets.length ?? 0).toBe(1);

    await page.locator('a[href="/app"]:visible').last().click(); // in-page navigation: the wallet area is mounted again
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("button", { name: short }).first()).toBeVisible({ timeout: 15_000 });

    // A public page after that: the visitor is known, so the button shows the wallet without a click.
    await page.goto("/en/ozran");
    await expect(page.getByTestId("hub-trade-locked").getByRole("button", { name: short })).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("wallet button without a connection", () => {
  test.use({ serviceWorkers: "block" }); // requests the service worker makes would pass the block below
  test("says so when the wallet code cannot be downloaded, and works on the next try", async ({ page }) => {
    await page.goto("/en", { waitUntil: "networkidle" });
    await page.route("**/_next/static/**", (r) => r.abort());
    await page.getByTestId("connect-wallet").first().click();
    await expect(page.getByText(/network error/i).first()).toBeVisible();
    await page.unroute("**/_next/static/**");
    await page.getByTestId("connect-wallet").first().click();
    await expect(page.getByTestId("wallet-picker")).toBeVisible();
  });
});
