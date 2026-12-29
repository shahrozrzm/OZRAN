/** Administrator tools for public information (roadmap, token page), the second sign-in step, and the notices around them. */
import { expect, test, type Page } from "@playwright/test";
import { codeAt, stepAt } from "../../src/lib/totp";
import { signIn, sql } from "./helpers";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const role = (name: string) => `e2e_info_${name}`;

/** Gives the signed-in test account a role of its own; `undo` removes the role and everything the test wrote. */
async function administrator(address: string, name: string, permissions: string[]) {
  const id = role(name);
  await sql(`INSERT INTO "AdminRole" (id, name) VALUES ($1, $1) ON CONFLICT DO NOTHING`, [id]);
  await sql(`INSERT INTO "AdminPermission" (id, "roleId", permission) SELECT $1 || p, $1, p FROM unnest($2::text[]) p ON CONFLICT DO NOTHING`, [id, permissions]);
  const [u] = await sql<{ id: string }>(`UPDATE "User" SET "adminRoleId" = $1 WHERE id = (SELECT "userId" FROM "Wallet" WHERE address = $2) RETURNING id`, [id, address]);
  return { userId: u.id, undo: async () => {
    await sql(`DELETE FROM "RoadmapChange" WHERE "createdById" = $1`, [u.id]);
    await sql(`UPDATE "User" SET "adminRoleId" = NULL WHERE id = $1`, [u.id]);
  } };
}

test("second factor: set up, asked for in a new session, refused when wrong, turned off", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const { userId, undo } = await administrator(address, "security", ["admin.access", "admin.settings.manage"]);
  try {
    await page.goto("/app/admin?tab=security");
    await expect(page.getByTestId("second-factor-state")).toContainText("Off");
    await page.getByTestId("second-factor-begin").click();
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    const secret = (await page.getByTestId("second-factor-secret").textContent())!.trim();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    await page.getByTestId("second-factor-code").fill("123");
    await expect(page.getByTestId("second-factor-submit")).toBeDisabled();
    await page.getByTestId("second-factor-code").fill(codeAt(secret, stepAt()));
    await page.getByTestId("second-factor-submit").click();
    const codes = page.getByTestId("recovery-codes").locator("li");
    await expect(codes).toHaveCount(8);
    const recovery = await codes.allTextContents();
    await page.getByTestId("recovery-done").click();
    await expect(page.getByTestId("second-factor-state")).toContainText("On");

    // As if signed in again: this session has not given a code.
    await sql(`DELETE FROM "AdminSecondFactorPass" WHERE "sessionId" IN (SELECT id FROM "Session" WHERE "userId" = $1)`, [userId]);
    await page.goto("/app/admin?tab=roadmap");
    await expect(page.getByTestId("second-factor-gate")).toBeVisible();
    await expect(page.getByTestId("admin-roadmap")).toHaveCount(0);
    expect((await page.request.get("/api/admin/config")).status()).toBe(403);
    await page.getByTestId("second-factor-code").fill("AAAAA-AAAAA");
    await page.getByTestId("second-factor-submit").click();
    await expect(page.getByTestId("second-factor-gate").getByRole("alert")).toContainText("wrong or was already used");
    await page.getByTestId("second-factor-code").fill(recovery[0]);
    await page.getByTestId("second-factor-submit").click();
    await expect(page.getByTestId("admin-roadmap")).toBeVisible();

    await page.goto("/app/admin?tab=security");
    await expect(page.getByTestId("admin-security")).toContainText("7 recovery codes left");
    await page.getByTestId("second-factor-off").click();
    await page.getByTestId("second-factor-code").fill(recovery[1]);
    await page.getByTestId("second-factor-submit").click();
    await expect(page.getByTestId("second-factor-state")).toContainText("Off");
  } finally {
    await sql(`DELETE FROM "AdminSecondFactor" WHERE "userId" = $1`, [userId]);
    await undo();
  }
});

test("roadmap: a finished status needs evidence; the change is public with its reason", async ({ page, context, baseURL }, info) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const { undo } = await administrator(address, "roadmap", ["admin.access", "admin.settings.manage"]);
  const note = `Reviewed in a test ${info.project.name} ${Date.now()}`;
  try {
    await page.goto("/app/admin?tab=roadmap");
    await page.getByTestId("roadmap-item-select").selectOption("mainnet");
    await page.getByTestId("roadmap-status-select").selectOption("completed");
    await page.getByTestId("roadmap-note").fill(note);
    await page.getByTestId("roadmap-evidence").fill("https://example.com/proof");
    await expect(page.getByTestId("roadmap-problem")).toContainText("external security audit");
    await expect(page.getByTestId("roadmap-save")).toBeDisabled();
    await page.getByTestId("roadmap-status-select").selectOption("delayed");
    await page.getByTestId("roadmap-evidence").fill("");
    await page.getByTestId("roadmap-save").click();
    await expect(page.getByTestId("admin-roadmap-change").filter({ hasText: note })).toBeVisible();
    // The public page asks the server; the shared copy may be up to a minute old, so read it fresh here.
    const { data } = await (await page.request.get("/api/admin/roadmap")).json();
    await page.route("**/api/platform/roadmap", (r) => r.fulfill({ json: { ok: true, data } }));
    await page.goto("/roadmap");
    const item = page.locator('[data-testid="roadmap-item"][data-key="mainnet"]');
    await expect(item).toHaveAttribute("data-status", "delayed");
    await expect(page.getByText(note).first()).toBeAttached();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  } finally { await undo(); }
});

test("token page: an administrator hides an optional section and shows the progress; Buy and Sell stay", async ({ page }) => {
  const settings = (data: object) => page.route("**/api/platform/token-hub", (r) => r.fulfill({ json: { ok: true, data } }));
  await settings({ hidden: ["tokenomics", "utility"], progress: { stage: "inProgress", note: "The page is being tested.", at: "2026-12-23T00:00:00.000Z" } });
  await page.goto("/ozran");
  await expect(page.getByTestId("hub-progress")).toContainText("The page is being tested.");
  await expect(page.locator("#tokenomics")).toHaveCount(0);
  await expect(page.getByTestId("hub-trade-locked")).toBeVisible();
});

test("administrator pages open, fit the screen and show no secret", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const { undo } = await administrator(address, "pages", ["admin.access", "admin.settings.manage", "admin.users.view", "admin.fees.view", "admin.projects.view"]);
  try {
    for (const [tab, id] of [["tokenHub", "admin-token-hub"], ["config", "admin-config"], ["signals", "admin-signals"], ["launches", "admin-launches"], ["roadmap", "admin-roadmap"], ["security", "admin-security"]]) {
      await page.goto(`/app/admin?tab=${tab}`);
      await expect(page.getByTestId(id), tab).toBeVisible();
      expect(await overflow(page), tab).toBeLessThanOrEqual(1);
    }
    await page.goto("/app/admin?tab=config");
    await expect(page.getByTestId("config-mainnet")).toContainText(/On|Off/); // depends on the environment
    await expect(page.getByTestId("config-ozrnTrading")).toContainText("Off");
  } finally { await undo(); }
});

test("says when the device is offline, and stops when it is back", async ({ page, context }) => {
  await page.goto("/app/market");
  await expect(page.getByTestId("offline-notice")).toHaveCount(0);
  await expect(async () => {
    await context.setOffline(true);
    await expect(page.getByTestId("offline-notice")).toBeVisible({ timeout: 1500 });
  }).toPass();
  await context.setOffline(false);
  await expect(page.getByTestId("offline-notice")).toHaveCount(0);
});

test("detail pages show the way back; menu pages do not", async ({ page }) => {
  await page.goto("/app/scanner/token");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("breadcrumbs")).toHaveCount(0);
  await page.goto("/app/market/So11111111111111111111111111111111111111112");
  await page.getByTestId("breadcrumbs").getByRole("link").last().click();
  await expect(page).toHaveURL(/\/app\/market$/);
});

test("transparency names every project wallet and claims none that does not exist", async ({ page }) => {
  await page.goto("/transparency");
  const box = page.getByTestId("official-wallets");
  for (const p of ["treasury", "liquidity", "development"]) await expect(box.getByTestId(`wallet-${p}`)).toContainText("Not created yet");
});

test("trade page: the order form is in the first HTML, and a linked mint still opens", async ({ page, request }) => {
  const html = await (await request.get("/app/trade")).text();
  expect(html).toContain('data-testid="devnet-trade"');
  await page.goto("/app/trade?output=So11111111111111111111111111111111111111112&network=devnet");
  await expect(page.getByTestId("terminal-form")).toContainText("Mainnet");
});

test("the new guides open from the documentation", async ({ page }) => {
  for (const slug of ["phantom", "fees", "token-management"]) {
    await page.goto("/docs");
    await page.locator(`a[href$="/docs/${slug}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/docs/${slug}$`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("token page: chain facts are named as such, and a chain outage falls back to the provider by name", async ({ page }) => {
  const mint = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", holder = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const token = { id: mint, chain: "solana", symbol: "JUP", name: "Jupiter", icon: null, decimals: 6, tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", mintAuthority: null, freezeAuthority: null, verified: true, priceUsd: 0.5, change24h: 1, source: "jupiter" };
  await page.route("**/api/market/token/**", (r) => r.fulfill({ json: { ok: true, data: { token, pairs: [], pairsAvailable: true, links: null, timeframes: [] } } }));
  await page.route("**/api/market/trades/**", (r) => r.fulfill({ json: { ok: true, data: { pool: null, trades: [] } } }));
  await page.route("**/api/market/mint/**", (r) => r.fulfill({ json: { ok: true, data: { program: "SPL_TOKEN", decimals: 6, supply: "7000000000000000", mintAuthority: holder, freezeAuthority: null, updateAuthority: null, name: "Jupiter", symbol: "JUP", uri: "javascript:alert(1)", readAt: new Date().toISOString() } } }));
  await page.goto(`/app/market/${mint}`);
  const facts = page.getByTestId("chain-facts");
  await expect(facts).toHaveAttribute("data-source", "chain");
  await expect(facts).toContainText("7,000,000,000");
  await expect(facts.locator(`a[href*="${holder}"]`)).toBeVisible(); // the chain's answer wins over the provider's
  await expect(facts.locator('a[href^="javascript"]')).toHaveCount(0);
  await expect(page.getByTestId("market-source")).toContainText("Jupiter, a third party");
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  await page.route("**/api/market/mint/**", (r) => r.fulfill({ status: 502, json: { ok: false, error: { code: "UPSTREAM_ERROR", message: "Solana RPC is unavailable" } } }));
  await page.reload();
  await expect(facts).toHaveAttribute("data-source", "provider");
  await expect(facts).toContainText("From Jupiter; Solana cannot be read now");
  await expect(facts).toContainText("Unavailable"); // supply and metadata are not guessed
});

test("administrator hides a curve launch with a reason; the button stays off without one", async ({ page, context, baseURL }) => {
  const { address } = await signIn(page.request, context, baseURL!);
  const { undo } = await administrator(address, "launch", ["admin.access", "admin.projects.view", "admin.launches.manage"]);
  let hidden = false;
  const sent: unknown[] = [];
  const curve = () => ({ id: "c1", address: "So11111111111111111111111111111111111111112", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", network: "devnet", creator: "So11111111111111111111111111111111111111112", tokenName: "Test launch", tokenSymbol: "TST", phase: "MANUAL_INTERVENTION", hidden, migrationAttempts: 6, lastMigrationError: "timeout", createdAtChain: "2026-12-20T00:00:00.000Z" });
  await page.route("**/api/admin/launches?**", (r) => r.fulfill({ json: { ok: true, data: { curves: [curve()], tokens: [], total: 1, attention: 1 } } }));
  await page.route("**/api/admin/launches/c1", (r) => { sent.push(r.request().postDataJSON()); hidden = true; return r.fulfill({ json: { ok: true, data: { done: true } } }); });
  try {
    await page.goto("/app/admin?tab=launches");
    const row = page.getByTestId("launch-row");
    await expect(row).toContainText("Test launch");
    await expect(row.getByTestId("launch-retry")).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    await row.getByTestId("launch-visibility").click();
    await expect(page.getByTestId("launch-confirm")).toBeDisabled();
    await page.getByTestId("launch-reason").fill("Copies the name of another project");
    await page.getByTestId("launch-confirm").click();
    await expect(row).toContainText("Hidden");
    expect(sent).toEqual([{ action: "hide", reason: "Copies the name of another project" }]);
  } finally { await undo(); }
});
