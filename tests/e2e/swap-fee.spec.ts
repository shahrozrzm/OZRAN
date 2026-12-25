import { expect, test } from "@playwright/test";
import { sql } from "./helpers";

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
// A public, valid address used as the test treasury (no funds move: quotes and pages only).
const TREASURY = "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o";

test.describe.serial("swap fee", () => {
  test.beforeAll(async () => {
    await sql(`INSERT INTO "PlatformFee" ("id","key","network","bps","treasury","enabled","updatedAt") VALUES ('fee_trading_bps_mainnet','trading_bps:mainnet','mainnet',30,$1,true,NOW())
      ON CONFLICT ("key") DO UPDATE SET "bps" = 30, "treasury" = $1, "enabled" = true`, [TREASURY]);
  });
  test.afterAll(async () => {
    await sql(`UPDATE "PlatformFee" SET "treasury" = NULL WHERE "key" = 'trading_bps:mainnet'`);
  });

  test("fees page shows the live rate of each network, the curve fee and what a token costs in total", async ({ page }) => {
    const keys = ["trading_bps:devnet", "curve_trade_bps:devnet"];
    const before = await sql<{ id: string; key: string; network: string | null; lamports: string | null; bps: number | null; treasury: string | null; enabled: boolean }>(`SELECT * FROM "PlatformFee" WHERE "key" = ANY($1)`, [keys]);
    const set = (key: string, bps: number, enabled: boolean) => sql(`INSERT INTO "PlatformFee" ("id","key","network","bps","treasury","enabled","updatedAt") VALUES ($1,$1,'devnet',$2,$3,$4,NOW())
      ON CONFLICT ("key") DO UPDATE SET "bps" = $2, "treasury" = $3, "enabled" = $4`, [key, bps, TREASURY, enabled]);
    try {
      // CR-08: the Devnet cell used to say "Not charged" whatever was configured. CR-18: the curve fee had no row.
      await set("trading_bps:devnet", 30, true);
      await set("curve_trade_bps:devnet", 100, true);
      await page.goto("/fees");
      await expect(page.getByTestId("fee-trading_bps-mainnet")).toHaveText("0.3%");
      await expect(page.getByTestId("fee-trading_bps-devnet")).toHaveText("0.3%");
      await expect(page.getByTestId("fee-curve_trade_bps-devnet")).toHaveText("1%");
      await expect(page.getByTestId("treasury-devnet").filter({ hasText: TREASURY })).toBeVisible();
      await expect(page.getByTestId("token-cost")).toContainText("0.01 SOL for the Metaplex program");
      await expect(page.getByTestId("token-cost")).toContainText("about 0.0032 SOL");
      await expect(page.getByTestId("token-cost")).toContainText("0.00001 SOL for two signatures");
      await set("trading_bps:devnet", 30, false);
      await set("curve_trade_bps:devnet", 0, true);
      await page.reload();
      await expect(page.getByTestId("fee-trading_bps-devnet")).toHaveText("Not charged");
      await expect(page.getByTestId("fee-curve_trade_bps-devnet")).toHaveText("Not charged");
    } finally {
      await sql(`DELETE FROM "PlatformFee" WHERE "key" = ANY($1)`, [keys]);
      for (const r of before) await sql(`INSERT INTO "PlatformFee" (id, key, network, lamports, bps, treasury, enabled, "updatedAt") VALUES ($1,$2,$3::"Network",$4,$5,$6,$7,now())`, [r.id, r.key, r.network, r.lamports, r.bps, r.treasury, r.enabled]);
    }
  });

  test("the token creator shows every cost and the total before anything is signed", async ({ page }) => {
    // The network's answer for a deposit, so the numbers do not depend on a public node: (size + 128) x 2,575 lamports.
    await page.route("**/api/rpc/devnet", async (route) => {
      const one = (c: { id: unknown; method: string; params?: number[] }) => ({ jsonrpc: "2.0", id: c.id, result: c.method === "getMinimumBalanceForRentExemption" ? (c.params![0] + 128) * 2_575 : null });
      const body = route.request().postDataJSON();
      await route.fulfill({ json: Array.isArray(body) ? body.map(one) : one(body) });
    });
    let down = true;
    await page.route("**/api/tokens/fees?*", (route) => down
      ? route.fulfill({ status: 503, json: { ok: false, error: { code: "UNAVAILABLE", message: "Not now" } } })
      : route.fulfill({ json: { ok: true, data: { lamports: "50000000", treasury: TREASURY } } }));
    await page.goto("/app/create");
    const next = page.getByRole("button", { name: "Continue" });
    // What is typed before the page's scripts run is lost (UX-1 in docs/OPEN_ISSUES_REGISTER.md), so fill until it stays.
    await expect(async () => {
      await page.locator("#tk-name").fill("Cost Test");
      await page.locator("#tk-symbol").fill("COST");
      await next.click();
      await expect(page.locator("#tk-supply")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 40_000 });
    await page.locator("#tk-supply").fill("1000000");
    for (let i = 0; i < 3; i++) await next.click();
    const cost = page.getByTestId("creation-cost");
    // An amount that could not be read is not "None": no total either, and a way to ask again.
    await expect(cost.getByTestId("cost-platform")).toHaveText("…");
    await expect(cost.getByTestId("cost-total")).toHaveText("…");
    down = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(cost.getByTestId("cost-rent")).toHaveText("0.003188 SOL");
    await expect(cost.getByTestId("cost-network")).toHaveText("0.000010 SOL");
    await expect(cost.getByTestId("cost-metaplex")).toHaveText("0.010000 SOL");
    await expect(cost.getByTestId("cost-platform")).toHaveText("0.050000 SOL");
    await expect(cost.getByTestId("cost-total")).toHaveText("0.063198 SOL");
    await expect(cost).toContainText("Devnet SOL is free test money without any value.");
  });

  test("quote states the fee on SOL pairs and none on token-to-token", async ({ request }) => {
    test.setTimeout(60_000);
    // The quote route caches the fee config for 60 s; wait until it reflects the row set above.
    await expect.poll(async () => (await (await request.get(`/api/trade/quote?inputMint=${SOL}&outputMint=${USDC}&amount=1000000000&slippageBps=50`)).json()).data.platformFee, { timeout: 65_000, intervals: [5_000] })
      .toEqual({ lamports: "3000000", bps: 30 });
    const tok = await (await request.get(`/api/trade/quote?inputMint=${USDC}&outputMint=${BONK}&amount=10000000&slippageBps=50`)).json();
    expect(tok.data.platformFee).toBeNull();
  });
});
