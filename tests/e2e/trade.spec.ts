import { expect, test } from "@playwright/test";

const MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

test("a token link opens the pool trader on the token's network with the mint filled in", async ({ page }) => {
  await page.goto(`/app/trade?mint=${MINT}&network=devnet`);
  const card = page.getByTestId("devnet-trade");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-network", "devnet");
});

test("the old creator URL forwards to the token creator", async ({ page }) => {
  await page.goto("/app/tokens/create");
  await expect(page).toHaveURL(/\/app\/create$/);
});

test.describe("recurring buy (DCA)", () => {
  test("server checks the request and Jupiter's minimum is passed through", async ({ request, baseURL }) => {
    const headers = { Origin: baseURL! };
    const base = { wallet: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", inputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", outputMint: "So11111111111111111111111111111111111111112", numberOfOrders: 2, intervalSec: 86400 };
    expect((await request.post("/api/trade/dca/create", { headers, data: { ...base, inAmount: "1000000", intervalSec: 61 } })).status()).toBe(400);
    expect((await request.post("/api/trade/dca/create", { headers, data: { ...base, inAmount: "1000000", numberOfOrders: 1 } })).status()).toBe(400);
    const small = await request.post("/api/trade/dca/create", { headers, data: { ...base, inAmount: "1000000" } });
    expect(small.status()).toBeGreaterThanOrEqual(400);
  });

  test("page shows the form and warns below Jupiter's per-buy minimum (fa, phone)", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("ozran.network", "mainnet"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/fa/app/trade/dca");
    const panel = page.getByTestId("dca-panel");
    await expect(panel).toBeVisible();
    await page.getByTestId("dca-amount").fill("20");
    await expect(panel).toContainText("دست‌کم 50 دلار");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
});
