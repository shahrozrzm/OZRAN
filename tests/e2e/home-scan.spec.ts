import { expect, test } from "@playwright/test";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

test("the first page takes an address, or a link with one, straight to its scan", async ({ page }) => {
  await page.route("**/api/scanner/token/**", (r) => r.fulfill({ status: 404, json: { ok: false, error: { code: "NOT_FOUND", message: "x" } } }));
  await page.goto("/fa");
  const box = page.getByTestId("home-scan");
  await box.getByRole("textbox").fill("bonk");
  await box.getByRole("button").click();
  await expect(box.getByRole("alert")).toBeVisible();
  await box.getByRole("textbox").fill(`https://solscan.io/token/${MINT}`);
  await expect(box.getByRole("alert")).toHaveCount(0);
  await box.getByRole("button").click();
  await expect(page).toHaveURL(new RegExp(`/fa/app/scanner/token\\?address=${MINT}&network=mainnet$`));
  await expect(page.getByTestId("scan-input")).toHaveValue(MINT);
});

test("it also works before the page's scripts run, and fits a phone", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 360, height: 740 }, baseURL });
  const page = await context.newPage();
  for (const path of ["/", "/fa"]) {
    await page.goto(path);
    const box = page.getByTestId("home-scan");
    const b = (await box.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(360);
    await box.getByRole("textbox").fill(MINT);
    await box.getByRole("button").click();
    const url = new URL(page.url());
    expect(url.pathname).toMatch(/\/app\/scanner\/token$/);
    expect(url.searchParams.get("address")).toBe(MINT);
    expect(url.searchParams.get("network")).toBe("mainnet");
  }
  await context.close();
});

test("the token scanner leads to the Telegram bot", async ({ page, request }) => {
  await page.goto("/fa/app/scanner/token");
  const link = page.getByTestId("scan-telegram-bot");
  await expect(link).toBeVisible();
  const r = await request.get((await link.getAttribute("href"))!, { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  expect(r.headers().location).toMatch(/^https:\/\/t\.me\/[A-Za-z0-9_]+$/);
});
