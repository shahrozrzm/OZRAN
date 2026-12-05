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

  test("fees page shows the live rate", async ({ page }) => {
    await page.goto("/fees");
    await expect(page.getByTestId("fee-trading")).toHaveText("0.3%");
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
