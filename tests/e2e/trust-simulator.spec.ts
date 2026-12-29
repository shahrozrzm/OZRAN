import { expect, test, type Page } from "@playwright/test";
import { trustScore } from "../../src/lib/trust/score";

/** Wait until React has hydrated an input (its props are attached), so a fill is not reset. Slow under the WebKit dev server. */
async function waitHydrated(page: Page, testId: string) {
  await page.waitForFunction(
    (id) => { const el = document.querySelector(`[data-testid="${id}"]`); return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps")); },
    testId, { timeout: 90_000 },
  );
}

const MINT = "So11111111111111111111111111111111111111112";
const NOW = Math.floor(Date.now() / 1000);

/** A report built with the real scoring rules; the API is mocked so the page test does not depend on a live RPC. */
function report() {
  const r = trustScore({
    network: "devnet", program: "SPL_TOKEN", mintAuthority: "Auth111111111111111111111111111111111111111", freezeAuthority: null, extensions: [],
    metadata: { source: "metaplex", isMutable: true }, holders: [{ owner: "w1", percent: 40, ownerIsProgram: false }, { owner: "p1", percent: 30, ownerIsProgram: true }],
    creation: { blockTime: NOW - 3 * 86_400, exact: true }, creator: null, market: null, lp: null, nowSec: NOW,
  });
  return {
    ...r, network: "devnet", mint: MINT, name: "Test Token", symbol: "TST", icon: null, program: "SPL_TOKEN", decimals: 9, supply: "1000000000000000000",
    mintAuthority: "Auth111111111111111111111111111111111111111", freezeAuthority: null, extensions: [],
    holders: [
      { address: "a1", owner: "w1", percent: 40, ownerIsProgram: false },
      { address: "a2", owner: "p1", percent: 30, ownerIsProgram: true },
    ],
    creator: null, createdAt: NOW - 3 * 86_400, createdExact: true, market: null, pools: [], lp: null,
    limitations: ["devnetMarket", "programOwned", "general"], fetchedAt: new Date(NOW * 1000).toISOString(),
  };
}

const noHorizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.describe("Trust Score", () => {
  test("home explains the rules and the class ranges", async ({ page }) => {
    await page.goto("/app/trust");
    await expect(page.getByTestId("trust-rules")).toContainText("Mint authority");
    await expect(page.getByTestId("trust-example-USDC")).toBeVisible();
  });

  test("report shows score, class, incomplete status, factors and limitations", async ({ page }) => {
    await page.route(`**/api/trust/${MINT}**`, (r) => r.fulfill({ json: { ok: true, data: report() } }));
    await page.goto(`/app/trust/${MINT}?network=devnet`);
    const data = report();
    await expect(page.getByTestId("trust-ring")).toHaveAttribute("aria-label", `${data.score}/100`);
    await expect(page.getByTestId("trust-incomplete")).toContainText("Pool liquidity");
    await expect(page.getByTestId("trust-class")).toBeVisible();
    await expect(page.getByTestId("factor-mintAuthority")).toContainText("-25");
    await expect(page.getByTestId("factor-liquidity")).toContainText("Unavailable");
    await expect(page.getByTestId("trust-limits")).toContainText("Devnet");
    await expect(page.getByTestId("trust-fresh")).toBeVisible();
  });

  test("an address that is not a valid mint is a 404 page", async ({ page }) => {
    const res = await page.goto("/app/trust/not-a-mint");
    expect(res?.status()).toBe(404);
  });

  test("Persian report has no raw translation keys", async ({ page }) => {
    await page.route(`**/api/trust/${MINT}**`, (r) => r.fulfill({ json: { ok: true, data: report() } }));
    await page.goto(`/fa/app/trust/${MINT}?network=devnet`);
    await expect(page.getByTestId("trust-factors")).toBeVisible();
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/trustScore\.|factor\.[a-z]+\.[a-z]+/);
  });
});

test.describe("Launch Simulator", () => {
  test.describe.configure({ timeout: 150_000 }); // first compile + hydration under the dev server can be slow
  test("shows results for the example and updates live", async ({ page }) => {
    await page.goto("/app/simulator");
    await expect(page.getByTestId("sim-disclaimer")).toContainText("Nothing is created");
    await expect(page.getByTestId("sim-mcap")).toHaveText(/^\$12(\.00)?K$/);
    await expect(page.getByTestId("sim-compare")).toBeVisible();
    await expect(page.getByTestId("sim-warning-sellPressure")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await waitHydrated(page, "sim-sellVolumeSol");
    // Under the dev server a fill can land before hydration and be reset; retry until React has taken it.
    await expect(async () => {
      await page.getByTestId("sim-sellVolumeSol").fill("10");
      await expect(page.getByTestId("sim-warning-sellPressure")).toHaveCount(0, { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
  });

  test("validation errors replace the results, and reset restores the example", async ({ page }) => {
    await page.goto("/app/simulator");
    await page.waitForLoadState("networkidle");
    await waitHydrated(page, "sim-creatorPct");
    await expect(async () => {
      await page.getByTestId("sim-creatorPct").fill("30");
      await expect(page.getByTestId("sim-alloc-sum")).toContainText("120", { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByTestId("sim-invalid")).toBeVisible();
    await expect(page.getByTestId("sim-results")).toHaveCount(0);
    await page.getByTestId("sim-liquiditySol").fill("-1");
    await expect(page.getByTestId("sim-error-negative").first()).toBeVisible();
    await page.getByTestId("sim-reset").click();
    await expect(page.getByTestId("sim-results")).toBeVisible();
    await expect(page.getByTestId("sim-creatorPct")).toHaveValue("10");
  });

  test("CSV export downloads a file", async ({ page }) => {
    await page.goto("/app/simulator");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("sim-csv").click()]);
    expect(dl.suggestedFilename()).toBe("ozran-simulation-exmpl.csv");
  });

  test("fits a phone screen in Persian (no horizontal overflow)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/fa/app/simulator");
    await expect(page.getByTestId("sim-results")).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
    await page.goto("/fa/app/trust");
    await expect(page.getByTestId("trust-rules")).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
  });

  test("bonding-curve mode: program math, labelled estimates, warnings and validation", async ({ page }) => {
    await page.goto("/app/simulator");
    await page.getByTestId("sim-mode-curve").click();
    await expect(page.getByTestId("curve-sim-disclaimer")).toContainText("estimates, not forecasts");
    await expect(page.getByTestId("csim-pool-sol")).toHaveText("4.8 SOL");
    await expect(page.getByTestId("csim-compare")).toContainText("Estimate");
    await expect(page.getByTestId("csim-aggressive-graduated")).toContainText("Round");
    await expect(page.getByTestId("csim-warning-firstBuyLarge")).toBeVisible();
    await page.getByTestId("csim-reserveSol").fill("0.1");
    await expect(page.getByTestId("csim-error-reserveTooSmall")).toBeVisible();
    await expect(page.getByTestId("csim-invalid")).toBeVisible();
    await page.getByTestId("csim-reset").click();
    await expect(page.getByTestId("csim-results")).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("csim-csv").click()]);
    expect(dl.suggestedFilename()).toBe("ozran-curve-simulation.csv");
  });

  test("bonding-curve mode fits a phone screen in Persian", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/fa/app/simulator");
    await page.getByTestId("sim-mode-curve").click();
    await expect(page.getByTestId("csim-results")).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
  });
});
