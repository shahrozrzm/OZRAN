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

test.describe("order endpoints refuse what they should never forward", () => {
  const signed = async (programId: string) => {
    const { Keypair, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } = await import("@solana/web3.js");
    const kp = Keypair.generate();
    const ix = new TransactionInstruction({ programId: new PublicKey(programId), keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: true }], data: Buffer.alloc(64, 1) });
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi", instructions: [ix] }).compileToV0Message());
    tx.sign([kp]);
    return Buffer.from(tx.serialize()).toString("base64");
  };
  const unsigned = async () => {
    const { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } = await import("@solana/web3.js");
    const kp = Keypair.generate();
    return Buffer.from(new VersionedTransaction(new TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi", instructions: [SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: kp.publicKey, lamports: 1 }), SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: kp.publicKey, lamports: 2 })] }).compileToV0Message()).serialize()).toString("base64");
  };
  for (const kind of ["limit", "dca"] as const) {
    test(`${kind}: unsigned transactions and transactions for other programs are refused before reaching Jupiter`, async ({ request, baseURL }) => {
      const headers = { Origin: baseURL! };
      const post = (signedTransaction: string) => request.post(`/api/trade/${kind}/execute`, { headers, data: { signedTransaction, requestId: "test", kind: "create" } });
      const u = await post(await unsigned());
      expect(u.status()).toBe(400);
      expect(await u.text()).toMatch(/not signed/i);
      const foreign = await post(await signed("9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3"));
      expect(foreign.status()).toBe(400);
      expect(await foreign.text()).toMatch(/Not a Jupiter/);
      // The other order program is not accepted either.
      const other = await post(await signed(kind === "limit" ? "DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M" : "j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X"));
      expect(other.status()).toBe(400);
    });
  }
  test("limit create rejects identical mints and bad addresses", async ({ request, baseURL }) => {
    const headers = { Origin: baseURL! };
    const base = { wallet: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", inputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", makingAmount: "1000000", takingAmount: "1000000" };
    expect((await request.post("/api/trade/limit/create", { headers, data: base })).status()).toBe(400);
    expect((await request.post("/api/trade/limit/create", { headers, data: { ...base, outputMint: "not-an-address" } })).status()).toBe(400);
    expect((await request.post("/api/trade/limit/cancel", { headers, data: { wallet: base.wallet, order: "nope" } })).status()).toBe(400);
  });
});
