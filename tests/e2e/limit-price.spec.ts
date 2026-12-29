import { expect, test, type Page } from "@playwright/test";

/** Guests only: the quotes are answered here, nothing is signed in, signed or sent. */

/** Answers every quote at `price` buy units for one sell unit (both with the given decimals), in whole base units. */
async function market(page: Page, price: number, sell: number, buy: number) {
  const asked: string[] = [];
  await page.addInitScript(() => localStorage.setItem("ozran.network", "mainnet"));
  await page.route("**/api/trade/quote?*", (route) => {
    const q = new URL(route.request().url()).searchParams;
    asked.push(q.get("amount")!);
    const out = Math.floor((Number(q.get("amount")) / 10 ** sell) * price * 10 ** buy);
    return route.fulfill({ json: { ok: true, data: { platformFee: null, quote: { inputMint: q.get("inputMint"), outputMint: q.get("outputMint"), inAmount: q.get("amount"), outAmount: String(out), otherAmountThreshold: String(out), slippageBps: 50, priceImpactPct: "0", routePlan: [] } } } });
  });
  return asked;
}

test("the market price of a cheap token is not rounded away (BUG-127)", async ({ page }) => {
  // SOL (9 decimals) stands in for the cheap token: one unit is worth 1.95 base units of USDC.
  const asked = await market(page, 0.00000195039, 9, 6);
  await page.goto("/app/trade/limit");
  const at = page.getByRole("button", { name: "Market", exact: true });
  await expect(at).toBeVisible({ timeout: 20_000 });
  await at.click();
  expect(Math.abs(Number(await page.locator("#lo-price").inputValue()) / 0.00000195039 - 1)).toBeLessThan(0.001);
  expect(asked.length).toBeGreaterThan(1);
});

test("selling far below the market needs its own yes, for that price only (BUG-126)", async ({ page }) => {
  await market(page, 60, 9, 6);
  await page.goto("/app/trade/limit");
  await expect(page.getByRole("button", { name: "Market", exact: true })).toBeVisible({ timeout: 20_000 });
  const price = page.locator("#lo-price"), yes = page.getByTestId("limit-loss-yes");
  await price.fill("58"); // 3.3 percent below: said, but not stopped
  await expect(page.getByText(/below market/)).toBeVisible();
  await expect(yes).toHaveCount(0);
  await price.fill("6"); // a missing zero
  await expect(page.getByText("I accept selling 90.00% below the market price")).toBeVisible();
  await expect(yes).not.toBeChecked();
  await yes.check();
  await expect(yes).toBeChecked();
  await price.fill("7");
  await expect(yes).not.toBeChecked();
  await price.fill("66");
  await expect(yes).toHaveCount(0);
});

test("a recurring buy and a limit order warn about a token nobody has checked", async ({ page }) => {
  await market(page, 60, 9, 6);
  const mint = "9n4nbM75f5Ui33ZbPYXn59EwSgE8CGsHtAeTH5YFeJ9E";
  await page.route("**/api/market/search?*", (route) => route.fulfill({ json: { ok: true, data: { items: [{ id: mint, chain: "solana", symbol: "FAKE", name: "Fake Coin", decimals: 6, icon: null, verified: false }] } } }));
  for (const path of ["limit", "dca"]) {
    await page.goto(`/app/trade/${path}`);
    const warn = page.getByText(/is not verified by Jupiter/);
    await expect(page.getByTestId("token-select")).toHaveCount(2, { timeout: 20_000 });
    await expect(warn).toHaveCount(0);
    await page.getByTestId("token-select").nth(1).click();
    await page.getByRole("dialog").getByRole("textbox").fill("fake");
    await page.getByRole("dialog").getByText("Fake Coin").click();
    await expect(warn, path).toBeVisible();
  }
});

test("the market price is read again, and its absence is said (BUG-137)", async ({ page }) => {
  await page.clock.install();
  let price = 60, down = false;
  await page.addInitScript(() => localStorage.setItem("ozran.network", "mainnet"));
  await page.route("**/api/trade/quote?*", (route) => {
    if (down) return route.fulfill({ status: 502, json: { ok: false, error: { code: "UPSTREAM_ERROR", message: "Jupiter is unavailable" } } });
    const out = String(Math.floor(Number(new URL(route.request().url()).searchParams.get("amount")) / 1000 * price));
    return route.fulfill({ json: { ok: true, data: { platformFee: null, quote: { outAmount: out } } } });
  });
  await page.goto("/app/trade/limit");
  await expect(page.getByText("Market: 60")).toBeVisible({ timeout: 20_000 });
  await page.locator("#lo-price").fill("60");
  await expect(page.getByTestId("limit-loss-yes")).toHaveCount(0);
  price = 90;
  await page.clock.runFor(61_000);
  await expect(page.getByText("Market: 90")).toBeVisible();
  await expect(page.getByTestId("limit-loss-yes")).not.toBeChecked(); // 60 is a third below the market now
  down = true;
  await page.clock.runFor(61_000);
  await expect(page.getByText("Market: 90")).toBeVisible(); // a price of a minute ago still guards
  await page.clock.runFor(6 * 60_000);
  await expect(page.getByText(/market price could not be read/)).toBeVisible();
  await expect(page.getByText("Market: 90")).toHaveCount(0);
});
