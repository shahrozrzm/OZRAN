import { expect, test, type Page } from "@playwright/test";
import { Keypair } from "@solana/web3.js";

/**
 * Wallet scanner UI with fixed API answers (no RPC traffic): input validation, Devnet holdings without prices,
 * Token-2022 and NFT labels, activity kinds with a failed badge and "load more" paging, and the error state.
 */
const addr = () => Keypair.generate().publicKey.toBase58();
const sig = (n: number) => `${"5".repeat(80)}${String(n).padStart(8, "A")}`;

function holdings(address: string, mints: { a: string; nft: string; t22: string }) {
  const h = (mint: string, o: Partial<{ program: string; uiAmount: number; decimals: number; likelyNft: boolean; amount: string }>) => ({
    mint, program: "SPL_TOKEN", amount: "1", uiAmount: 1, decimals: 6, symbol: null, name: null, icon: null, priceUsd: null, valueUsd: null, likelyNft: false, ...o,
  });
  return {
    address, network: "devnet", lamports: 2_500_000_000, sol: 2.5, solPriceUsd: null, solValueUsd: null,
    holdings: [h(mints.a, { uiAmount: 300, amount: "300000000" }), h(mints.t22, { program: "TOKEN_2022", uiAmount: 10, decimals: 2, amount: "1000" }), h(mints.nft, { likelyNft: true, decimals: 0 })],
    totalValueUsd: null, unpricedCount: 2, pricing: "devnet", nftCount: 1, nftProvider: null,
    activity: { blockTime: 1_700_000_000, exact: true, recentCount: 3, recentTimes: [1_700_000_000, 1_700_086_400, 1_700_086_500] },
  };
}
const txItem = (n: number, kind: string, o: Partial<{ success: boolean; solChange: number }> = {}) => ({
  signature: sig(n), blockTime: 1_700_000_000 - n * 60, success: true, feeLamports: 5000, kind, solChange: 0, tokenChanges: [], programs: [{ id: "11111111111111111111111111111111", name: "System Program" }], ...o,
});

async function routeScanner(page: Page, address: string, mints: { a: string; nft: string; t22: string }) {
  const seen: string[] = [];
  await page.route(`**/api/scanner/wallet/${address}?*`, (r) => r.fulfill({ json: { ok: true, data: holdings(address, mints) } }));
  await page.route(`**/api/scanner/wallet/${address}/transactions?*`, (r) => {
    const before = new URL(r.request().url()).searchParams.get("before");
    seen.push(before ?? "");
    const data = before
      ? { items: [txItem(3, "program")], nextBefore: null }
      : { items: [txItem(1, "transfer_in", { solChange: 1_000_000_000 }), txItem(2, "swap", { success: false })], nextBefore: sig(2) };
    return r.fulfill({ json: { ok: true, data } });
  });
  return seen;
}

test.describe("Wallet scanner", () => {
  test("rejects an invalid address without calling the API", async ({ page }) => {
    let calls = 0;
    await page.route("**/api/scanner/wallet/**", (r) => { calls++; return r.abort(); });
    await page.goto("/app/scanner/wallet");
    await page.getByTestId("scan-input").fill("not-a-wallet");
    await page.getByTestId("scan-submit").click();
    await expect(page.getByText("Enter a valid Solana address")).toBeVisible();
    expect(calls).toBe(0);
  });

  test("the scanner API refuses bad input before asking the chain", async ({ request }) => {
    const a = addr();
    expect((await request.get("/api/scanner/wallet/not-a-wallet?network=devnet")).status()).toBe(400);
    expect((await request.get(`/api/scanner/wallet/${a}?network=testnet`)).status()).toBe(400);
    expect((await request.get(`/api/scanner/wallet/${a}/transactions?network=devnet&before=xyz`)).status()).toBe(400);
  });

  test("shows Devnet holdings without inventing prices, and labels Token-2022 and NFTs", async ({ page }) => {
    const address = addr();
    const mints = { a: addr(), nft: addr(), t22: addr() };
    await routeScanner(page, address, mints);
    await page.goto(`/app/scanner/wallet?address=${address}&network=devnet`);
    await expect(page.getByText("Devnet assets have no market value.").first()).toBeVisible();
    const table = page.getByTestId("wallet-holdings");
    await expect(table.locator("tbody tr")).toHaveCount(4); // SOL + 3 tokens
    await expect(table).toContainText("2.5");
    await expect(table).toContainText("Token-2022");
    await expect(table).toContainText("NFT");
    // No value is shown for any Devnet asset.
    await expect(table.locator("tbody tr").first().locator("td").last()).toHaveText("—");
    await expect(page.getByText("Possible NFTs")).toBeVisible();
  });

  test("activity shows kinds, a failed badge and loads the next page", async ({ page }) => {
    const address = addr();
    const seen = await routeScanner(page, address, { a: addr(), nft: addr(), t22: addr() });
    await page.goto(`/app/scanner/wallet?address=${address}&network=devnet`);
    await page.getByRole("tab", { name: "Activity" }).click();
    const rows = page.getByTestId("wallet-tx");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute("data-kind", "transfer_in");
    await expect(rows.nth(0)).toContainText("Received");
    await expect(rows.nth(0)).toContainText("+1 SOL");
    await expect(rows.nth(1)).toContainText("Failed");
    await expect(rows.nth(0).getByRole("link", { name: "Open in explorer" })).toHaveAttribute("href", new RegExp(sig(1)));
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2)).toContainText("Program interaction");
    // The first page may be asked for twice in development (React StrictMode); the next page exactly once.
    expect(seen.filter(Boolean)).toEqual([sig(2)]);
    await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  });

  test("a failed scan shows an error with a retry, not empty results", async ({ page }) => {
    const address = addr();
    // Every request fails until the user presses retry (the dev server may send the first request twice).
    let failing = true;
    await page.route(`**/api/scanner/wallet/${address}?*`, (r) => {
      return failing
        ? r.fulfill({ status: 502, json: { ok: false, error: { code: "UPSTREAM", message: "The Solana network did not answer" } } })
        : r.fulfill({ json: { ok: true, data: holdings(address, { a: addr(), nft: addr(), t22: addr() }) } });
    });
    await page.goto(`/app/scanner/wallet?address=${address}&network=devnet`);
    await expect(page.getByText("The Solana network did not answer")).toBeVisible();
    await expect(page.getByTestId("wallet-holdings")).toHaveCount(0);
    failing = false;
    await page.getByRole("alert").getByRole("button").click();
    await expect(page.getByTestId("wallet-holdings")).toBeVisible();
  });
});
