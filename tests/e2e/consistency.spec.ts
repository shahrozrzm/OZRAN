/**
 * Two pages must not give two answers to one question, and a page in one language must not fall back to English codes or
 * another script's digits (BUG-050 to BUG-054).
 */
import { expect, test, type Page } from "@playwright/test";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { installFakePhantom, signIn, sql } from "./helpers";

const key = () => bs58.encode(nacl.sign.keyPair().publicKey);
const SOL = "So11111111111111111111111111111111111111112", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const ok = (data: unknown) => ({ json: { ok: true, data } });

/** Every wallet on the stand-in network holds 1.2345 SOL and nothing else. */
async function chain(page: Page) {
  await page.route("**/api/rpc/**", async (route) => {
    const q = route.request().postDataJSON();
    const one = (c: { id: unknown; method: string }) => ({ jsonrpc: "2.0", id: c.id, result: { context: { slot: 1 }, value: c.method === "getBalance" ? 1_234_500_000 : c.method === "getAccountInfo" ? null : [] } });
    await route.fulfill({ json: Array.isArray(q) ? q.map(one) : one(q) });
  });
}

test("with several linked wallets the overview says it shows one of them", async ({ page, context, request, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  await chain(page);
  await page.goto("/app");
  const card = page.getByTestId("wallet-card");
  await expect(card).toContainText("1.2345 SOL");
  await expect(card.getByTestId("wallet-card-others")).toHaveCount(0);
  await sql('INSERT INTO "Wallet"(id,address,"userId","verifiedAt") SELECT $1,$2,"userId",now() FROM "Wallet" WHERE address=$3', [`two${Date.now()}`, key(), address]);
  await page.reload();
  await expect(card.getByTestId("wallet-card-others")).toContainText("one of your 2 linked wallets");
});

test("a vault of a wallet linked later is counted on the overview, as in the list", async ({ request, context, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  const id = `cons${Date.now()}`;
  const [owner] = await sql<{ id: string }>('INSERT INTO "User"(id,"updatedAt") VALUES($1,now()) RETURNING id', [`${id}u`]);
  try {
    await sql('INSERT INTO "Vault"(id,name,kind,custody,network,address,"createdById","updatedAt") VALUES($1,\'Team\',\'PROJECT\',\'WATCH_ONLY\',\'devnet\',$2,$3,now())', [id, key(), owner.id]);
    await sql('INSERT INTO "VaultMember"(id,"vaultId",address) VALUES($1,$1,$2)', [id, address]);
    expect((await (await request.get("/api/vaults")).json()).data.vaults).toHaveLength(1);
    expect((await (await request.get("/api/me/summary")).json()).data.vaults).toBe(1);
  } finally { await sql('DELETE FROM "User" WHERE id=$1', [owner.id]); }
});

test("a Devnet token has the same amount in the trade history as anywhere else, not base units", async ({ page, request, context, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  const id = `amt${Date.now()}`, mint = key();
  await sql('INSERT INTO "Token"(id,mint,network,program,decimals,name,symbol,"creatorWallet","createSignature","verifiedAt") VALUES($1,$2,\'devnet\',\'SPL_TOKEN\',6,\'Amount\',\'AMT\',$3,$1,now())', [id, mint, address]);
  await sql('INSERT INTO "TradingHistory"(id,"userId",network,wallet,signature,"inputMint","outputMint","inAmount","outAmount",route) SELECT $1,"userId",\'devnet\',address,$1,$2,$3,1000000000,2500000,\'cpmm\' FROM "Wallet" WHERE address=$4', [id, SOL, mint, address]);
  await sql('INSERT INTO "TokenLockRecord"(id,address,network,mint,funder,beneficiary,category,total,claimed,"startAt","cliffAt","endAt","updatedAt") VALUES($1,$2,\'devnet\',$3,$4,$4,\'team\',1000000000,250000000,now(),now(),now(),now())', [id, key(), mint, address]);
  try {
    await page.goto("/app/trade/history");
    await expect(page.getByRole("cell", { name: "2.5 AMT" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("base units");
    await page.goto("/app/creator");
    await expect(page.getByTestId("creator-locks")).toContainText("250 / 1,000");
  } finally {
    await sql('DELETE FROM "TokenLockRecord" WHERE id=$1', [id]);
    await sql('DELETE FROM "Token" WHERE id=$1', [id]);
  }
});

test.describe("limit orders", () => {
  const order = { orderKey: key(), inputMint: SOL, outputMint: USDC, makingAmount: "1", takingAmount: "250", remainingMakingAmount: "1", expiredAt: null, createdAt: new Date().toISOString(), status: "Open" };
  const open = async (page: Page) => {
    await chain(page);
    await page.addInitScript(() => localStorage.setItem("ozran.network", "mainnet"));
    await page.route("**/api/trade/quote?*", (r) => r.fulfill(ok({ quote: { outAmount: "200000000" } })));
    await page.route("**/api/trade/limit/orders?*", (r) => r.fulfill(ok({ orders: [r.request().url().includes("status=history") ? { ...order, status: "Cancelled" } : order] })));
  };
  test.beforeEach(async ({ request }) => {
    const health = await (await request.get("/api/health")).json();
    test.skip(!(health.data ?? health).mainnetEnabled, "This build has Mainnet turned off");
  });

  test("an order of the account's wallet can be cancelled after connecting, and its state is translated", async ({ page, context, request, baseURL }) => {
    await signIn(request, context, baseURL!);
    await open(page);
    await page.goto("/fa/app/trade/limit");
    await expect(page.getByTestId("orders-connect").getByTestId("connect-wallet")).toBeVisible();
    await expect(page.locator("main")).not.toContainText("Open");
    await page.getByRole("tab").last().click();
    await expect(page.locator("main")).toContainText("لغو");
    await expect(page.locator("main")).not.toContainText("Cancelled");
  });

  test("a failed cancellation is told in words, not in an internal code", async ({ page, context }) => {
    await installFakePhantom(context, { signsTransactions: true });
    await page.addInitScript(() => localStorage.setItem("walletName", JSON.stringify("Phantom")));
    await open(page);
    const answers = ["INSUFFICIENT_FUNDS", "SIMULATION_FAILED: {\"Custom\":1} Program log: x", "User rejected the request."];
    await page.route("**/api/trade/limit/cancel", (r) => r.fulfill({ status: 400, json: { ok: false, error: { code: "BAD_REQUEST", message: answers.shift() ?? "" } } }));
    await page.goto("/app/trade/limit");
    for (const text of ["Not enough SOL in your wallet", "refused a trial run", "You rejected the request"]) {
      await page.locator("main").getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: text })).toBeVisible();
    }
    await expect(page.locator("[data-sonner-toaster]")).not.toContainText(/INSUFFICIENT_FUNDS|SIMULATION_FAILED/);
  });
});

test("a sale shows the account's own contribution without a connected wallet, and never hides a read that failed (BUG-055)", async ({ page, request, context, baseURL }) => {
  const { address } = await signIn(request, context, baseURL!);
  const id = `sale${Date.now()}`, sale = key(), now = Math.floor(Date.now() / 1000);
  const [owner] = await sql<{ id: string }>('INSERT INTO "User"(id,"updatedAt") VALUES($1,now()) RETURNING id', [`${id}u`]);
  await sql('INSERT INTO "Project"(id,slug,"ownerId",name,"tokenName","tokenSymbol",description,status,"updatedAt") VALUES($1,$1,$2,\'Sale\',\'Sale\',\'SLE\',\'A sale for this test only\',\'APPROVED\',now())', [id, owner.id]);
  let down = true;
  try {
    // Contribution account: discriminator, sale, contributor, 1.5 SOL, nothing claimed, not refunded.
    const data = Buffer.alloc(8 + 64 + 17);
    data.set([182, 187, 14, 111, 72, 167, 242, 212], 0);
    data.set(bs58.decode(sale), 8); data.set(bs58.decode(address), 40);
    data.writeBigUInt64LE(1_500_000_000n, 72);
    await page.route("**/api/rpc/**", async (route) => {
      if (down) return route.fulfill({ status: 502, json: { success: false, error: { code: "UPSTREAM_ERROR", message: "down" } } });
      const q = route.request().postDataJSON();
      const one = (c: { id: unknown; method: string }) => ({ jsonrpc: "2.0", id: c.id, result: { context: { slot: 1 }, value: c.method === "getAccountInfo"
        ? { lamports: 1, owner: SOL, data: [data.toString("base64"), "base64"], executable: false, rentEpoch: 0, space: data.length } : c.method === "getBalance" ? 0 : [] } });
      await route.fulfill({ json: Array.isArray(q) ? q.map(one) : one(q) });
    });
    await page.route("**/api/projects/*/sale", (r) => r.fulfill(ok({ programId: SOL, network: "devnet", enabled: true, deployed: true, now, sale: {
      phase: "live", address: sale, creator: key(), saleId: "1", tokenMint: key(), quoteMint: SOL, treasury: key(), rateNum: "1", rateDen: "1", softCap: "2000000000", hardCap: "10000000000",
      minContribution: "100000000", maxPerWallet: "5000000000", startTs: now - 60, endTs: now + 3600, tgeBps: 10000, cliffSeconds: 0, vestingSeconds: 0, tokensDeposited: "10000000000", totalRaised: "1500000000",
      contributors: 1, finalized: false, finalizedTs: 0, cancelled: false, depositReclaimed: false, guardian: null, paused: false, totalEntitled: "0", totalClaimed: "0", totalRefunded: "0",
    } })));
    await page.goto(`/app/launchpad/${id}`);
    await page.getByRole("tab", { name: "Launch plan" }).click();
    const failed = page.getByTestId("sale-mine-failed");
    await expect(failed).toContainText("could not be read", { timeout: 30_000 });
    down = false;
    await failed.getByRole("button").click();
    await expect(page.locator("main")).toContainText("1.5 SOL");
    await expect(failed).toHaveCount(0);
    await expect(page.getByTestId("sale-connect")).toBeVisible();
  } finally { await sql('DELETE FROM "User" WHERE id=$1', [owner.id]); }
});

test("Persian pages keep to Persian digits and labels", async ({ page }) => {
  const names = ["AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG", "HHH", "III"];
  const items = names.map((symbol, i) => ({ id: key(), symbol, name: symbol, priceUsd: 1, marketCap: 1e6 * (i + 1), volume24h: 1e5, change24h: i - 4, verified: true, source: "jupiter" }));
  await page.route("**/api/market/tokens?*", (r) => r.fulfill(ok({ items, total: 100, page: 1, pageSize: 25 })));
  await page.goto("/fa/app/analytics");
  const main = page.locator("main");
  await expect(main).toContainText("سایر");
  await expect(main.getByText("Other", { exact: true })).toHaveCount(0);
  await page.goto("/fa/app/market");
  await expect(main).toContainText("نمایش ۱–۲۵ از ۱۰۰");
  // No label of the page's frame is left in English.
  const labels = await page.locator("nav[aria-label], section[aria-label], [role=group][aria-label]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));
  expect(labels.filter((l) => /^[A-Za-z .+]+$/.test(l) && l !== "OZRAN")).toEqual([]);
});
