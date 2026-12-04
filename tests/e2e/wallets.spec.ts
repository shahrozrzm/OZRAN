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
