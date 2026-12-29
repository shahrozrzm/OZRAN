import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { installFakePhantom } from "./helpers";

/**
 * BUG-063 and BUG-064 in a real browser, without signing in anywhere: the sign-in requests are cut off, and "another
 * account was here" is what its browser would have left in storage. The rules per account are in account-device.test.ts.
 */
const noSignIn = (context: BrowserContext) => context.route("**/api/auth/wallet/**", (r) => r.abort());
const remember = (page: Page, items: Record<string, string>) => page.evaluate((o) => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }, items);
const item = (page: Page, k: string) => page.evaluate((key) => localStorage.getItem(key), k);
const open = async (page: Page) => { await page.getByTestId("connect-wallet").first().click(); return page.getByTestId("wallet-picker"); };

test("a wallet that another account connected is not connected for the next visitor", async ({ page, context }) => {
  await noSignIn(context);
  await installFakePhantom(context, { connectDelayMs: 20 });
  await page.goto("/en/app/market");
  await remember(page, { walletName: '"Phantom"', "ozran.walletOwner": "someone-else", "ozran.account": "someone-else" });
  const answered = page.waitForResponse("**/api/auth/session");
  await page.reload();
  await answered;
  await page.waitForTimeout(1200);
  await expect(page.getByTestId("wallet-menu")).toHaveCount(0);
  // The person can still pick that very wallet, and then it is theirs, also after a reload.
  const picker = await open(page);
  await picker.getByRole("button", { name: /phantom/i }).click();
  await expect(page.getByTestId("wallet-menu").first()).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("wallet-menu").first()).toBeVisible();
  expect(await item(page, "ozran.walletOwner")).toBe("guest");
});

test("a draft of another account is not shown to the next visitor, and is kept for its owner", async ({ page }) => {
  await page.goto("/en/app/market");
  await remember(page, { "ozran.account": "someone-else", "ozran.tokenDraft": JSON.stringify({ name: "Not Yours" }) });
  await page.goto("/en/app/create");
  await expect(page.locator("#tk-name")).toBeVisible();
  await expect.poll(() => item(page, "ozran.tokenDraft~someone-else")).toContain("Not Yours");
  await expect(page.locator("#tk-name")).toHaveValue("");
});

test("changing from one wallet to another connects the new one", async ({ page, context }) => {
  await noSignIn(context);
  await installFakePhantom(context, { connectDelayMs: 20 });
  await context.addInitScript(() => {
    // A second wallet, whose approval takes a moment.
    const icon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxIDEiLz4=";
    const account = { address: "SysvarC1ock11111111111111111111111111111111", publicKey: new Uint8Array(32), chains: ["solana:devnet"], features: ["solana:signTransaction"] };
    let accounts: unknown[] = [];
    const wallet = { version: "1.0.0", name: "Second Wallet", icon, chains: ["solana:devnet"], get accounts() { return accounts; }, features: {
      "standard:connect": { version: "1.0.0", connect: async () => { await new Promise((r) => setTimeout(r, 300)); accounts = [account]; return { accounts }; } },
      "standard:events": { version: "1.0.0", on: () => () => {} },
      "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy", 0], signTransaction: async () => [] },
    } };
    window.addEventListener("wallet-standard:app-ready", (e) => (e as CustomEvent).detail.register(wallet));
  });
  await page.goto("/en/app/market");
  await (await open(page)).getByRole("button", { name: /phantom/i }).click();
  const menu = page.getByTestId("wallet-menu").first();
  await expect(menu).toBeVisible();
  await expect(page.getByTestId("wallet-picker")).toHaveCount(0);
  await menu.click();
  await page.getByTestId("wallet-change").click();
  await page.getByTestId("wallet-picker").getByRole("button", { name: /second wallet/i }).click();
  await expect(menu).toContainText("Sysv");
});

test("a new wallet that never answers does not lock the picker: it says what to do", async ({ page, context }) => {
  await noSignIn(context);
  await installFakePhantom(context, { name: "Backpack", connectDelayMs: 10_000_000 });
  await page.goto("/en/app/market");
  const picker = await open(page);
  await expect(picker.getByTestId("just-installed")).toBeVisible();
  await picker.getByRole("button", { name: /backpack/i }).click();
  await expect(picker.getByTestId("wallet-no-answer")).toContainText("Backpack", { timeout: 20_000 });
  await picker.getByTestId("wallet-reload").first().click();
  await expect(page.getByTestId("connect-wallet").first()).toBeVisible();
});

test.describe("inside a wallet's browser without Solana", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MetaMaskMobile" });
  test("says that Solana must be turned on instead of searching without end", async ({ page }) => {
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByTestId("wallet-detecting")).toBeVisible();
    await expect(picker.getByTestId("wallet-not-found")).toBeVisible({ timeout: 10_000 });
    await expect(picker.getByTestId("wallet-detecting")).toHaveCount(0);
  });
});

test.describe("a phone browser", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
  test("every wallet in the list has a link into its app that carries this page's address", async ({ page, baseURL }) => {
    await page.goto("/auth?next=/app/create");
    await page.getByTestId("auth-connect-wallet").click();
    const picker = page.getByTestId("wallet-picker");
    await picker.getByTestId("more-wallets").click();
    const want: Record<string, string> = { Phantom: "phantom.app", Solflare: "solflare.com", Backpack: "backpack.app", MetaMask: "link.metamask.io", "Trust Wallet": "link.trustwallet.com", "Coinbase Wallet": "go.cb-w.com", "OKX Wallet": "web3.okx.com", "Bitget Wallet": "bkcode.vip" };
    for (const [name, host] of Object.entries(want)) {
      const href = (await picker.getByRole("link", { name: `Open in ${name}` }).getAttribute("href"))!;
      expect(new URL(href).host).toBe(host);
      expect(decodeURIComponent(decodeURIComponent(href))).toContain(`${new URL(baseURL!).host}/auth?next=/app/create`);
    }
    await expect(picker.getByTestId("other-wallet")).toBeVisible();
  });
});

test("the token creator says when the look-alike check did not run (BUG-062)", async ({ page }) => {
  await page.route("**/api/tokens/similar?**", (r) => r.fulfill({ json: { ok: true, data: { matches: [], symbolCount: 0, verifiedCount: 0, incomplete: true } } }));
  await page.goto("/en/app/create");
  await page.locator("#tk-name").fill("Some Name");
  await page.locator("#tk-symbol").fill("SOME");
  await expect(page.getByTestId("lookalike-unknown")).toBeVisible();
});
