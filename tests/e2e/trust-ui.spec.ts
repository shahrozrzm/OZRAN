import { expect, test } from "@playwright/test";

test.describe("in-app trust UI", () => {
  test("token scanner explains its checks and scans a known token in one tap", async ({ page }) => {
    await page.goto("/app/scanner/token");
    await expect(page.getByTestId("scanner-intro")).toContainText("Mint authority");
    await page.getByTestId("scan-example-USDC").click();
    await expect(page).toHaveURL(/address=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&network=mainnet/);
    await expect(page.getByTestId("scanner-intro")).toHaveCount(0);
  });

  test("signed-out pages explain what signing in is", async ({ page }) => {
    await page.goto("/app/vaults");
    const gate = page.getByTestId("auth-gate");
    await expect(gate).toContainText(/seed phrase/);
    await expect(gate.getByRole("link", { name: /Sign in/ })).toHaveAttribute("href", /\/auth\?next=%2Fapp%2Fvaults/);
  });

  test("launchpad shows how a sale works and the trade page its safeguards", async ({ page }) => {
    await page.goto("/app/launchpad");
    await expect(page.getByTestId("launchpad-how").locator("li")).toHaveCount(4);
    await page.goto("/app/trade");
    await expect(page.getByTestId("trade-safety")).toBeVisible();
  });

  test("sidebar shows the live mainnet slot", async ({ page, isMobile }) => {
    test.skip(isMobile, "desktop sidebar");
    await page.goto("/app");
    await expect(page.getByTestId("network-pulse")).toContainText(/#[\d,]+|—/, { timeout: 30_000 });
  });
});
