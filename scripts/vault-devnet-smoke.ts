/**
 * Live DEVNET check of the deployed trading vault (Phase 5b, stage S7 evidence for the program itself).
 * Run by the "Trading vault program (Devnet)" workflow with mode=smoke. Uses only devnet SOL.
 *
 *  1. The devnet deployer creates a throwaway token (no mint or freeze authority) and a small Raydium CPMM pool.
 *  2. As vault OWNER it creates (or reuses) its trading vault, deposits 0.05 SOL, signs limits and authorises a
 *     throwaway EXECUTOR key generated in this run (never stored).
 *  3. The executor buys 0.02 SOL of the token through the program, then sells 100% of the position.
 *  4. The owner revokes the executor and withdraws the vault's SOL.
 * Every step uses the same builders the app and server use (src/lib/vault/program.ts) and prints its signature.
 * Usage: npx tsx scripts/vault-devnet-smoke.ts <devnetRpcUrl> <ownerKeypairFile>
 */
import { readFileSync } from "node:fs";
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction, type TransactionInstruction,
} from "@solana/web3.js";
import {
  AuthorityType, MINT_SIZE, NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction,
  createInitializeMint2Instruction, createMintToInstruction, createSetAuthorityInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { CPMM, buildCreatePoolIxs, buildSwapIxs, decodePool, loadPoolState, pickCreateConfig, quoteExactIn } from "../src/lib/solana/cpmm";
import {
  MAX_FEE_BPS, RULE_NO_FREEZE_AUTHORITY, RULE_NO_MINT_AUTHORITY, buildCreateVault, buildDepositSol, buildExecuteBuy, buildExecuteSell, buildSetExecutor,
  buildSetPolicy, buildSetTerms, buildWithdraw, decodeFeeConfig, decodePosition, decodeVault, feeOf, positionAddress, signalId, swapBudget,
  treasuryWsol, vaultAta, vaultContext,
} from "../src/lib/vault/program";
import { sellAmount } from "../src/lib/vault/plan";

const [rpc, keyFile] = process.argv.slice(2);
if (!rpc || !keyFile || !/devnet/.test(rpc)) throw new Error("usage: vault-devnet-smoke.ts <devnetRpcUrl> <ownerKeypairFile> (devnet only)");
const SOL = 1_000_000_000n;
const link = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const connection = new Connection(rpc, "confirmed");
  const owner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyFile, "utf8")) as number[]));
  const executor = Keypair.generate();
  const c = vaultContext("devnet", owner.publicKey)!;
  const step = async (name: string, ixs: TransactionInstruction[], signers: Keypair[]) => {
    const sig = await sendAndConfirmTransaction(connection, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
    console.log(`${name}: ${link(sig)}`);
    return sig;
  };
  const tokens = async (a: PublicKey) => BigInt((await connection.getTokenAccountBalance(a, "confirmed").catch(() => ({ value: { amount: "0" } }))).value.amount);
  console.log(`Owner ${owner.publicKey.toBase58()}  vault ${c.vault.toBase58()}  executor (this run only) ${executor.publicKey.toBase58()}`);

  // 1. Token and pool.
  const mint = Keypair.generate();
  const ownerAta = getAssociatedTokenAddressSync(mint.publicKey, owner.publicKey);
  await step("token", [
    SystemProgram.createAccount({ fromPubkey: owner.publicKey, newAccountPubkey: mint.publicKey, lamports: await connection.getMinimumBalanceForRentExemption(MINT_SIZE), space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
    createInitializeMint2Instruction(mint.publicKey, 6, owner.publicKey, null),
    createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, ownerAta, owner.publicKey, mint.publicKey),
    createMintToInstruction(mint.publicKey, ownerAta, owner.publicKey, 1_000_000_000_000n),
    createSetAuthorityInstruction(mint.publicKey, owner.publicKey, AuthorityType.MintTokens, null),
  ], [owner, mint]);
  const cfg = await pickCreateConfig(connection, mint.publicKey, "devnet");
  if (!cfg) throw new Error("no CPMM config allows pool creation");
  const { ixs: poolIxs, pool } = buildCreatePoolIxs({ owner: owner.publicKey, config: cfg, tokenMint: mint.publicKey, tokenProgram: TOKEN_PROGRAM_ID, solAmount: (3n * SOL) / 10n, tokenAmount: 500_000_000_000n });
  await step("pool", poolIxs, [owner]);
  await sleep(4_000); // the pool opens one second after creation

  // 2. Vault, deposit, limits, executor; and the executor's fee money.
  const exists = await connection.getAccountInfo(c.vault, "confirmed");
  const now = BigInt(Math.floor(Date.now() / 1000));
  const policy = { maxBuy: SOL / 50n, dailyBuyCap: SOL / 20n, dailySellCount: 5, expiresAt: now + 86_400n, allowSells: true, sellFloorBps: 0, mintRules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY };
  await step("vault setup (owner)", [
    ...(exists ? [] : [buildCreateVault(c, owner.publicKey)]),
    ...buildDepositSol(c, owner.publicKey, SOL / 20n),
    buildSetPolicy(c, owner.publicKey, policy),
    buildSetExecutor(c, owner.publicKey, executor.publicKey),
    buildSetTerms(c, owner.publicKey, MAX_FEE_BPS, 0), // stage C: accept the fee (at most the 1 % ceiling)
    SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: executor.publicKey, lamports: 20_000_000 }),
  ], [owner]);
  // Stage C: the config's fee and the treasury that receives it.
  const fee = decodeFeeConfig((await connection.getAccountInfo(c.feeConfig, "confirmed"))!.data);
  const tw = treasuryWsol(fee.treasury);
  console.log(`  OZRAN fee ${fee.feeBps} bps to ${fee.treasury.toBase58()}`);

  const poolAcc = await connection.getAccountInfo(pool, "confirmed");
  const state = async () => (await loadPoolState(connection, decodePool(pool, poolAcc!.data, "devnet")))!;
  const route = (s: Awaited<ReturnType<typeof state>>, side: "buy" | "sell", amountIn: bigint, minOut: bigint) => {
    const swap = buildSwapIxs({ owner: c.vault, state: s, side, amountIn, minOut }).find((ix) => ix.programId.equals(CPMM.devnet.programId))!;
    return { route: swap.keys.map((k) => ({ ...k, isSigner: false })), routeData: swap.data };
  };

  // 3. Executor buys, then sells everything.
  const out = vaultAta(c.vault, mint.publicKey);
  const wsol0 = await tokens(c.wsolAta);
  let s = await state();
  const swapIn = swapBudget(SOL / 50n, fee.feeBps);
  const qb = quoteExactIn(s, "buy", swapIn, 100)!;
  const tw0 = await tokens(tw);
  await step("executor BUY 0.02 SOL (swap + fee)", [
    createAssociatedTokenAccountIdempotentInstruction(executor.publicKey, out, c.vault, mint.publicKey),
    createAssociatedTokenAccountIdempotentInstruction(executor.publicKey, tw, fee.treasury, NATIVE_MINT),
    buildExecuteBuy({ c, executor: executor.publicKey, mint: mint.publicKey, signal: await signalId(`smoke-buy-${now}`), signalTs: BigInt(Math.floor(Date.now() / 1000)), amountIn: SOL / 50n, minOut: qb.minOut, swapProgram: CPMM.devnet.programId, treasury: fee.treasury, ...route(s, "buy", swapIn, qb.minOut) }),
  ], [executor]);
  if ((await tokens(tw)) - tw0 !== feeOf(swapIn, fee.feeBps)) throw new Error("treasury did not receive the buy fee");
  const bought = await tokens(out);
  if (bought < qb.minOut) throw new Error(`bought ${bought} < minOut ${qb.minOut}`);
  console.log(`  vault received ${bought} token units (min ${qb.minOut}); vault WSOL ${wsol0} -> ${await tokens(c.wsolAta)}`);

  const pos = decodePosition((await connection.getAccountInfo(positionAddress(c.programId, c.vault, mint.publicKey), "confirmed"))!.data);
  const amountIn = sellAmount(pos.amount, 10_000, bought)!;
  s = await state();
  const qs = quoteExactIn(s, "sell", amountIn, 100)!;
  const wsol1 = await tokens(c.wsolAta);
  await step("executor SELL 100% of the position", [
    buildExecuteSell({ c, executor: executor.publicKey, mint: mint.publicKey, signal: await signalId(`smoke-sell-${now}`), signalTs: BigInt(Math.floor(Date.now() / 1000)), shareBps: 10_000, minOut: qs.minOut - feeOf(qs.minOut, fee.feeBps), positionPayer: pos.payer, swapProgram: CPMM.devnet.programId, treasury: fee.treasury, ...route(s, "sell", amountIn, qs.minOut) }),
  ], [executor]);
  const wsol2 = await tokens(c.wsolAta);
  if (await tokens(out) !== 0n || wsol2 - wsol1 < qs.minOut - feeOf(qs.minOut, fee.feeBps)) throw new Error("sell did not settle as expected");
  console.log(`  treasury WSOL ${tw0} -> ${await tokens(tw)} (buy and sell fees)`);
  if (await connection.getAccountInfo(positionAddress(c.programId, c.vault, mint.publicKey), "confirmed")) throw new Error("position still open");
  console.log(`  vault WSOL ${wsol1} -> ${wsol2} (+${wsol2 - wsol1}, min ${qs.minOut}); position closed`);
  const v = decodeVault((await connection.getAccountInfo(c.vault, "confirmed"))!.data);
  console.log(`  vault state: executions ${v.executions}, bought today ${v.boughtToday}, sells today ${v.sellsToday}, open positions ${v.openPositions}`);

  // 4. Owner revokes and withdraws; the executor's leftover SOL goes back.
  const ownerWsol = getAssociatedTokenAddressSync(NATIVE_MINT, owner.publicKey);
  await step("owner revoke + withdraw all SOL", [
    buildSetExecutor(c, owner.publicKey, PublicKey.default),
    ...buildWithdraw(c, owner.publicKey, NATIVE_MINT, wsol2),
    createCloseAccountInstruction(ownerWsol, owner.publicKey, owner.publicKey),
  ], [owner]);
  const left = await connection.getBalance(executor.publicKey, "confirmed");
  if (left > 5_000) await step("executor returns leftover SOL", [SystemProgram.transfer({ fromPubkey: executor.publicKey, toPubkey: owner.publicKey, lamports: left - 5_000 })], [executor]);
  if ((await tokens(c.wsolAta)) !== 0n) throw new Error("vault not emptied");
  console.log("SMOKE OK");
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
