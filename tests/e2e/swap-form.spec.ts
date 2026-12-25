/**
 * The Mainnet swap form with a throwaway wallet and a stand-in network: every RPC and trade answer comes from this file, so
 * nothing is sent to Solana. The browser's own checks before signing run for real on a real (unsent) transaction.
 */
import { expect, test, type Page } from "@playwright/test";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import { installFakePhantom } from "./helpers";

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUPITER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const TREASURY = "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o";
const BALANCE = 2_000_000_000;
const ok = (data: unknown) => ({ json: { ok: true, data } });

/** A wallet with 2 SOL on a stand-in Mainnet, not signed in. `bps`: the OZRAN fee; null while it cannot be read. */
async function open(page: Page, state: { bps: number | null }) {
  const { address } = await installFakePhantom(page.context(), { signsTransactions: true });
  const sent: string[] = [], records: { signature: string }[] = [];
  let swap: { amount: bigint; fee: bigint } | null = null;
  const quote = (amount: string) => {
    const out = (BigInt(amount) * 200n) / 1_000n; // 1 SOL = 200 USDC
    return { inputMint: SOL, outputMint: USDC, inAmount: amount, outAmount: String(out), otherAmountThreshold: String((out * 995n) / 1_000n), priceImpactPct: "0.0001", slippageBps: 50, swapMode: "ExactIn", routePlan: [{ percent: 100, swapInfo: { label: "Test pool" } }] };
  };
  const fee = (amount: string) => (state.bps ? (BigInt(amount) * BigInt(state.bps)) / 10_000n : 0n);
  const account = (lamports: number, data = "") => ({ lamports, owner: SystemProgram.programId.toBase58(), data: [data, "base64"], executable: false, rentEpoch: 0, space: 0 });

  await page.addInitScript(() => { localStorage.setItem("ozran.network", "mainnet"); localStorage.setItem("walletName", JSON.stringify("Phantom")); });
  await page.route("**/api/trade/fee?network=mainnet", (r) => state.bps == null
    ? r.fulfill({ status: 503, json: { ok: false, error: { code: "UNAVAILABLE", message: "Not now" } } })
    : r.fulfill(ok({ fee: state.bps ? { bps: state.bps, treasury: TREASURY } : null, status: { reason: "ok" } })));
  await page.route("**/api/trade/quote?*", (r) => {
    const amount = new URL(r.request().url()).searchParams.get("amount")!;
    return r.fulfill(ok({ quote: quote(amount), platformFee: state.bps ? { lamports: String(fee(amount)), bps: state.bps } : null }));
  });
  await page.route("**/api/trade/swap", (r) => {
    const b = r.request().postDataJSON() as { amount: string; wallet: string };
    const payer = new PublicKey(b.wallet);
    swap = { amount: BigInt(b.amount), fee: fee(b.amount) };
    const instructions = [
      new TransactionInstruction({ programId: new PublicKey(JUPITER), keys: [{ pubkey: payer, isSigner: true, isWritable: true }], data: Buffer.from([1, 2, 3]) }),
      ...(swap.fee ? [SystemProgram.transfer({ fromPubkey: payer, toPubkey: new PublicKey(TREASURY), lamports: swap.fee })] : []),
    ];
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions }).compileToV0Message());
    return r.fulfill(ok({ quote: quote(b.amount), transaction: Buffer.from(tx.serialize()).toString("base64"), platformFee: swap.fee ? { lamports: String(swap.fee), bps: state.bps, treasury: TREASURY } : null, lastValidBlockHeight: 1_000 }));
  });
  await page.route("**/api/trade/record", (r) => { records.push(r.request().postDataJSON()); return r.fulfill(ok({ trade: null, receipt: true })); });
  await page.route("**/api/rpc/mainnet", (r) => {
    const answer = ({ id, method, params }: { id: unknown; method: string; params: unknown[] }) => {
      const context = { slot: 1 };
      const result = (() => {
        switch (method) {
          case "getBalance": return { context, value: BALANCE };
          case "getMultipleAccounts": return { context, value: (params[0] as string[]).map((a) => (a === address ? account(BALANCE) : null)) };
          case "simulateTransaction": {
            const token = Buffer.alloc(165);
            token.writeBigUInt64LE(BigInt(quote(String(swap!.amount)).outAmount), 64);
            const ata = getAssociatedTokenAddressSync(new PublicKey(USDC), new PublicKey(address)).toBase58();
            const after = BALANCE - Number(swap!.amount + swap!.fee) - 5_000;
            const watched = (params[1] as { accounts: { addresses: string[] } }).accounts.addresses;
            return { context, value: { err: null, logs: [], unitsConsumed: 1, accounts: watched.map((a) => (a === address ? account(after) : a === ata ? account(2_039_280, token.toString("base64")) : null)) } };
          }
          case "sendTransaction": {
            const s = bs58.encode(Buffer.from(params[0] as string, "base64").subarray(1, 65));
            sent.push(s);
            return s;
          }
          case "getSignatureStatuses": return { context, value: [{ slot: 1, confirmations: null, err: null, confirmationStatus: "finalized" }] };
          case "getBlockHeight": return 1;
          default: return null;
        }
      })();
      return { jsonrpc: "2.0", id, result };
    };
    const body = r.request().postDataJSON();
    return r.fulfill({ json: Array.isArray(body) ? body.map(answer) : answer(body) });
  });
  await page.goto("/app/trade");
  await expect(page.getByTestId("swap-max")).toBeVisible({ timeout: 20_000 });
  return { sent, records, amount: page.getByRole("textbox", { name: "You pay" }) };
}

test.describe("Mainnet swap form", () => {
  test.beforeEach(async ({ request }) => {
    const health = await (await request.get("/api/health")).json();
    test.skip(!(health.data ?? health).mainnetEnabled, "This build has Mainnet turned off");
  });

  test("MAX leaves room for the OZRAN fee, and the fee is stated once (CR-05, CR-06)", async ({ page }) => {
    const { amount } = await open(page, { bps: 30 });
    // (2 - 0.01 kept for the network) / 1.003
    for (const button of ["swap-max", "swap-presets-100"]) {
      await amount.fill("");
      await page.getByTestId(button).click();
      await expect(amount).toHaveValue("1.984047856");
    }
    const fee = page.getByTestId("swap-ozran-fee");
    await expect(fee).toHaveText("OZRAN fee (0.3%)0.005952143 SOL");
    await expect(page.getByText(/^OZRAN fee/)).toHaveCount(1);
    // The whole balance would not pay the fee on top.
    await amount.fill("2");
    await expect(page.getByRole("button", { name: "Insufficient SOL balance" })).toBeDisabled();
    await amount.fill("1.99");
    await expect(page.getByRole("button", { name: "Review swap" })).toBeEnabled();
  });

  test("without a fee the form says so and MAX keeps only the network's part", async ({ page }) => {
    const { amount } = await open(page, { bps: 0 });
    await page.getByTestId("swap-max").click();
    await expect(amount).toHaveValue("1.99");
    await expect(page.getByTestId("swap-ozran-fee")).toHaveText("OZRAN feeNone");
  });

  test("while the fee is not known, MAX keeps room for the highest one", async ({ page }) => {
    const { amount } = await open(page, { bps: null });
    await page.getByTestId("swap-max").click();
    await expect(amount).toHaveValue("1.970297029"); // (2 - 0.01) / 1.01, rounded down
  });

  test("a swap without signing in: the fee, its terms, and a receipt asked for (CR-07, CR-23)", async ({ page }) => {
    const { amount, sent, records } = await open(page, { bps: 30 });
    await amount.fill("1");
    await page.getByRole("button", { name: "Review swap" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("swap-ozran-fee")).toContainText("0.003 SOL");
    await expect(dialog.getByTestId("fee-note").getByRole("link", { name: "fee terms" })).toHaveAttribute("href", /\/legal\/terms#fees$/);
    await dialog.getByRole("button", { name: "Confirm and sign" }).click();
    await expect(page.getByText("Swap confirmed on-chain").first()).toBeVisible({ timeout: 20_000 });
    expect(sent).toHaveLength(1);
    await expect.poll(() => records).toEqual([{ signature: sent[0] }]);
    expect((await (await page.request.get("/api/auth/session")).json()).data.user).toBeNull();
  });
});
