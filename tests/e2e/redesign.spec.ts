import { expect, test, type Page } from "@playwright/test";
import { DOC_SLUGS } from "../../src/lib/docs";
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
  // The dev server sends this menu before its script runs (a production build does not), so wait until React listens to it.
  await page.waitForFunction(() => Object.keys(document.querySelector('[data-testid="side-tabs-select"]') ?? {}).some((k) => k.startsWith("__reactProps")));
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
  await expect(page.getByTestId("help-guides").getByRole("link")).toHaveCount(DOC_SLUGS.length);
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

test("admin: wide tables stay inside a phone screen, and sections are chosen from one menu", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const role = `e2e_side_${address.slice(0, 8)}`;
  await sql(`INSERT INTO "AdminRole" (id, name, description) VALUES ($1, $1, 'test')`, [role]);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT $1 || p, $1, p FROM unnest(ARRAY['admin.access','admin.audit.view','admin.fees.view','admin.reports.view','admin.users.view']) p`, [role]);
  await sql(`UPDATE "User" SET "adminRoleId" = $1 WHERE id = (SELECT "userId" FROM "Wallet" WHERE address = $2)`, [role, address]);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/admin");
    await expect(page.getByTestId("admin-todo")).toBeVisible();
    for (const k of ["fees", "revenue", "errors", "audit", "users"]) {
      await page.getByTestId("side-tabs-select").selectOption(k);
      await expect(page).toHaveURL(new RegExp(`tab=${k}`));
      await page.waitForLoadState("networkidle").catch(() => {});
      expect(await overflow(page), k).toBeLessThanOrEqual(1);
    }
    await expect(page.getByTestId("side-tabs-select").locator('option[value="copyBlocks"]')).toHaveCount(0); // no permission, no entry
  } finally {
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE "adminRoleId" = $1`, [role]);
    await sql(`DELETE FROM "AdminPermission" WHERE "roleId" = $1`, [role]);
    await sql(`DELETE FROM "AdminRole" WHERE id = $1`, [role]);
  }
});

test("market: the table's entrance animation never makes the page wider than the screen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/app/market", { waitUntil: "commit" });
  let widest = 0;
  for (let i = 0; i < 50; i++) { widest = Math.max(widest, await overflow(page).catch(() => 0)); await page.waitForTimeout(60); }
  await expect(page.locator("main table").first()).toBeAttached();
  expect(widest).toBeLessThanOrEqual(1);
});

test("documentation: words typed before the page's scripts arrive are still searched", async ({ page, context }) => {
  // Hold every script back, as a slow phone connection does.
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await context.route("**/_next/static/**/*.js*", async (r) => { await held; await r.continue().catch(() => {}); });
  await page.goto("/docs", { waitUntil: "commit" });
  const box = page.getByTestId("help-search");
  await box.fill("slippage");
  await expect(page.getByTestId("help-results")).toHaveCount(0);
  release();
  await expect(page.getByTestId("help-results").getByRole("link").first()).toBeVisible();
  await expect(box).toHaveValue("slippage");
});

// BUG-038: grid columns without a limit grew with their longest text, so a small phone (320 px) could be pushed sideways.
test("public pages fit a 320 px phone in every language", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const wide: string[] = [];
  await Promise.all(["en", "zh", "es", "ar", "fa", "ru", "fr"].map(async (l) => {
    const context = await browser.newContext({ viewport: { width: 320, height: 640 }, baseURL });
    const page = await context.newPage();
    for (const path of ["", "/ozran", "/community", "/roadmap", "/status", "/docs/api", "/docs/phantom", "/fees", "/security", "/faq"]) {
      await page.goto(`/${l}${path}`);
      await expect(page.locator("main").first()).toBeVisible();
      await page.waitForTimeout(400);
      const by = await overflow(page);
      if (by > 1) wide.push(`/${l}${path} by ${by}px`);
    }
    await context.close();
  }));
  expect(wide).toEqual([]);
});

for (const install of [false, true]) {
  test.describe(install ? "with the install button" : "without the install button", () => {
    // The button that installs the app appears at once for this browser, and in Chrome when the browser offers it.
    test.use(install ? { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" } : {});
    test("the app button in the header is on the screen at every width, in every language (BUG-057)", async ({ page, isMobile }) => {
      test.skip(isMobile, "sets its own widths");
      test.setTimeout(90_000);
      const bad: string[] = [];
      for (const l of ["en", "fa", "ar", "es", "fr", "ru", "zh"]) {
        await page.setViewportSize({ width: 1536, height: 700 });
        await page.goto(`/${l}/faq`);
        if (install) await expect(page.locator("header").getByTestId("install-app")).toBeVisible();
        for (const width of [640, 768, 1023, 1024, 1279, 1280, 1366, 1440, 1536]) {
          await page.setViewportSize({ width, height: 700 });
          const out = await page.locator('header a[href$="/app"]').first().evaluate((a) => { const b = a.getBoundingClientRect(); return Math.max(b.right - innerWidth, -b.left); });
          if (out > 0) bad.push(`${l} ${width}: ${Math.round(out)}px`);
          // X and Telegram: in the bar itself, or behind the menu button.
          const header = page.locator("header"), shown = (s: string) => header.locator(s).filter({ visible: true }).count();
          if (!(await shown('[data-testid="social-x"]')) && !(await shown("button[aria-expanded]:not([aria-haspopup])"))) bad.push(`${l} ${width}: no way to X and Telegram`);
        }
      }
      expect(bad).toEqual([]);
    });
  });
}

/** BUG-060: in Persian the "$" of $OZRN stood on the wrong side, some figures stayed in Latin digits, and text showed through the phone's tab bar. */
test.describe("Persian on a phone (BUG-060)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("the $ stands before OZRN, figures are Persian, the tab bar is solid", async ({ page }) => {
    // Position of "$" against the "O" as it is really drawn, for every visible $OZRN on the page.
    const sides = () => page.evaluate(() => {
      const out: boolean[] = [];
      const walk = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const m of n.textContent!.matchAll(/\$OZRN/g)) {
        const x = (at: number) => { const r = document.createRange(); r.setStart(n!, at); r.setEnd(n!, at + 1); return r.getBoundingClientRect(); };
        if (x(m.index).width) out.push(x(m.index).left < x(m.index + 1).left);
      }
      return out;
    });
    for (const path of ["/fa", "/fa/ozran", "/ar/ozran"]) {
      await page.goto(path);
      const found = await sides();
      expect(found.length, path).toBeGreaterThan(0);
      expect(found, path).not.toContain(false);
    }
    await page.route("**/api/market/tokens?*", (r) => r.fulfill({ json: { ok: true, data: { items: [], total: 100, page: 1, pageSize: 25, fetchedAt: new Date().toISOString(), summary: { count: 100, gainers: 52, losers: 48, unknownChange: 0, medianChange24h: 0.14, topGainer: null, topLoser: null, totalVolume24h: 1000, volumeReported: 100 } } } }));
    await page.goto("/fa/app/market");
    await expect(page.getByTestId("market-summary")).toContainText("۵۲/۴۸");
    expect(await page.getByTestId("market-summary").innerText()).not.toMatch(/[0-9]/);
    expect(await page.locator("nav.fixed").evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/^rgb\(/); // no alpha
  });
});
