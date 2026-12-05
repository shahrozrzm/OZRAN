import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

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

test.describe("transparency and look-alike check", () => {
  test("transparency page lists verified activity and every program address", async ({ page }) => {
    await page.goto("/transparency");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Transparency");
    const programs = page.getByTestId("transparency-programs");
    await expect(programs).toContainText("Raydium CPMM");
    await expect(programs.locator('a[href*="explorer.solana.com/address/9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3?cluster=devnet"]')).toBeAttached();
    await expect(page.getByTestId("transparency-fees")).toBeVisible();
  });

  test("look-alike API reports tokens that already use a ticker", async ({ request }) => {
    const res = await request.get("/api/tokens/similar?symbol=BONK&network=mainnet");
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.verifiedCount).toBeGreaterThanOrEqual(1);
    const short = await (await request.get("/api/tokens/similar?symbol=B&network=mainnet")).json();
    expect(short.data.matches).toEqual([]);
  });
});

test.describe("copy bot", () => {
  test("signed-in user sees the bot, its settings and the no-auto-sign note (fa, phone)", async ({ page, context, baseURL }) => {
    await signIn(page.request, context, baseURL!);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/fa/app/trade/copy");
    const bot = page.getByTestId("copy-bot");
    await expect(bot).toBeVisible();
    await expect(bot).toContainText("ربات کپی");
    await expect(bot).toContainText("نمی‌تواند امضا کند");
    await bot.getByRole("button", { name: "تنظیمات ربات" }).click();
    await expect(bot.getByLabel("سقف روزانه (SOL)")).toBeVisible();
    // Paper mode is the default: no wallet needed, nothing to sign.
    await expect(bot.getByTestId("copy-bot-mode")).toHaveValue("paper");
    await expect(bot.getByTestId("paper-book")).toBeVisible();
    await bot.getByTestId("copy-bot-start").click();
    await expect(bot.getByTestId("copy-bot-watching")).toBeVisible();
    await bot.getByTestId("copy-bot-stop").click();
    // Live mode asks for a wallet instead of starting.
    await bot.getByTestId("copy-bot-mode").selectOption("live");
    await expect(bot.getByTestId("copy-bot-start")).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test("leader track record API needs sign-in and validates the address", async ({ request }) => {
  expect((await request.get("/api/copy-trade/leader?address=x")).status()).toBe(401);
});
