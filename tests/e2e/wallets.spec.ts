import { expect, test } from "@playwright/test";

test.describe("wallet picker", () => {
  test("desktop: lists popular Solana wallets with install links, more behind a toggle", async ({ page }) => {
    await page.goto("/en/app/market");
    await page.getByRole("button", { name: /connect wallet/i }).first().click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByText("Phantom", { exact: true })).toBeVisible();
    await expect(picker.getByText("MetaMask", { exact: true })).toBeVisible();
    await expect(picker.getByText("OKX Wallet")).toHaveCount(0);
    await picker.getByTestId("more-wallets").click();
    for (const name of ["Trust Wallet", "Coinbase Wallet", "OKX Wallet", "Bitget Wallet"]) await expect(picker.getByText(name)).toBeVisible();
    await expect(picker.getByRole("link", { name: /install/i }).first()).toHaveAttribute("href", /^https:\/\//);
  });
});

test.describe("wallet picker on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", hasTouch: true });
  test("offers to open OZRAN inside wallet apps", async ({ page }) => {
    await page.goto("/en");
    await page.getByRole("button", { name: /connect wallet/i }).first().click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/browse\//);
    await picker.getByTestId("more-wallets").click();
    await expect(picker.getByRole("link", { name: "Open in Trust Wallet" })).toHaveAttribute("href", /link\.trustwallet\.com\/open_url\?coin_id=501/);
    await expect(picker.getByRole("link", { name: "Open in MetaMask" })).toHaveAttribute("href", /^https:\/\/metamask\.app\.link\/dapp\/localhost/);
  });
});

test.describe("inside a wallet's in-app browser on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Phantom/ios", hasTouch: true });
  test("connects Phantom and signs in with one tap", async ({ page, context }) => {
    const { installFakePhantom } = await import("./helpers");
    const { address } = await installFakePhantom(context);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // On a phone the app header shows "Sign in", which leads here.
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    const picker = page.getByTestId("wallet-picker");
    // Inside the wallet, the wallet itself is offered, never a link that reopens the page in the wallet.
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveCount(0);
    await picker.getByRole("button", { name: /phantom/i }).click();
    await expect(page.getByText(/signed in/i).first()).toBeVisible({ timeout: 15_000 });
    const session = await (await page.request.get("/api/auth/session")).json();
    expect(session.data.user.wallets.map((w: { address: string }) => w.address)).toContain(address);
    expect(errors).toEqual([]);
  });
});

test.describe("wallet picker on an Android phone", () => {
  test.use({ viewport: { width: 412, height: 915 }, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", hasTouch: true, isMobile: true });
  test("still offers to open OZRAN in Phantom when the phone wallet adapter is available", async ({ page }) => {
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    const picker = page.getByTestId("wallet-picker");
    await expect(picker.getByTestId("open-in-wallet-primary")).toHaveAttribute("href", /^https:\/\/phantom\.app\/ul\/browse\//);
  });
});

test.describe("phone browser → Phantom app → back to OZRAN", () => {
  test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", hasTouch: true });

  test("connects in Phantom, returns, signs in Phantom, returns signed in", async ({ page, context }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    const { address } = await routeFakePhantomDeeplinks(context);
    page.on("console", (m) => console.log(`DIAG console.${m.type()}: ${m.text()}`));
    page.on("pageerror", (e) => console.log(`DIAG pageerror: ${e.message}\n${e.stack}`));
    page.on("requestfailed", (r) => console.log(`DIAG requestfailed: ${r.url()} ${r.failure()?.errorText}`));
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) console.log(`DIAG nav: ${f.url()}`); });
    await page.goto("/fa/auth?next=/app/portfolio");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("phantom-connect").click();
    // Back from Phantom with the connection: one tap to sign.
    await expect(page).toHaveURL(/\/fa\/auth\/phantom$/);
    await page.getByTestId("phantom-sign").click();
    await expect(page.getByTestId("phantom-done")).toBeVisible();
    await expect(page).toHaveURL(/\/fa\/app\/portfolio/);
    const session = await (await page.request.get("/api/auth/session")).json();
    expect(session.data.user.wallets.map((w: { address: string }) => w.address)).toContain(address);
  });

  test("declining in Phantom shows a clear message", async ({ page, context }) => {
    const { routeFakePhantomDeeplinks } = await import("./helpers");
    await routeFakePhantomDeeplinks(context, { decline: "connect" });
    await page.goto("/en/auth");
    await page.getByTestId("auth-connect-wallet").click();
    await page.getByTestId("phantom-connect").click();
    await expect(page.getByTestId("phantom-error")).toHaveText(/declined/i);
  });
});
