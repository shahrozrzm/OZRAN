/**
 * Live DEVNET run of the SERVER executor (trading vault, stage S7 part 2). Devnet SOL only.
 * Run by the "Devnet evidence" workflow with mode=executor, against a throwaway Postgres database in the CI job.
 *
 * Unlike scripts/vault-devnet-smoke.ts, which signs the vault instructions itself, here every copy trade is decided,
 * built, simulated and sent by the production code path: runCopyAutomation() (the Worker's scheduled job) →
 * runVaultAutomation() → leaderSignals() reading a real leader's real swaps from the chain.
 *
 *  1. The devnet deployer (vault OWNER) creates a throwaway token with no authorities and a 0.6 SOL Raydium CPMM pool
 *     (above the Devnet pre-buy screen's 0.5 SOL floor), deposits 0.05 SOL in its vault, signs limits (0.02 SOL per buy, 0.05 SOL a day) and authorises an EXECUTOR key
 *     generated in this run (never stored; given to the server code through SWIG_EXECUTOR_KEY in this process only).
 *  2. Once the pool is older than the screen's minimum age (10 minutes; the run waits), a throwaway LEADER wallet
 *     buys the token. The scheduled job copies the buy into the vault. The screens are never lowered for this run.
 *  3. Replay: the job runs again and does not copy the same signal twice (database claim); an execute_buy carrying
 *     the same signal is refused by the program (on-chain receipt).
 *  4. The leader sells everything. The job copies the sell; the vault's position closes.
 *  5. Emergency stop: the owner pauses the vault; the job stops the automation and the program refuses any
 *     execution. Then the owner revokes the executor; the program refuses it again.
 *  6. The owner withdraws the vault's SOL; the throwaway keys return their leftover SOL. This clean-up (and revoking
 *     the executor) runs even when a step above fails.
 *
 * Usage (devnet only, local database only):
 *   DATABASE_URL=postgresql://…@localhost/… npx tsx --conditions=react-server scripts/vault-executor-devnet-live.ts <devnetRpcUrl> <ownerKeypairFile>
 */
import { readFileSync } from "node:fs";
import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionMessage, VersionedTransaction,
  sendAndConfirmTransaction, type TransactionInstruction,
} from "@solana/web3.js";
import {
  AuthorityType, MINT_SIZE, NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction,
  createInitializeMint2Instruction, createMintToInstruction, createSetAuthorityInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { CPMM, buildCreatePoolIxs, buildSwapIxs, decodePool, loadPoolState, pickCreateConfig, quoteExactIn } from "../src/lib/solana/cpmm";
import {
  MAX_FEE_BPS, RULE_NO_FREEZE_AUTHORITY, RULE_NO_MINT_AUTHORITY, buildCreateVault, buildDepositSol, buildExecuteBuy, buildSetExecutor, buildSetPaused,
  buildSetPolicy, buildSetTerms, buildWithdraw, decodeFeeConfig, decodeVault, positionAddress, signalId, vaultAta, vaultContext,
} from "../src/lib/vault/program";
import { SCREEN_DEFAULTS } from "../src/lib/copy-trade/screens";

const [rpcUrl, keyFile] = process.argv.slice(2);
if (!rpcUrl || !keyFile || !/devnet/.test(rpcUrl)) throw new Error("usage: vault-executor-devnet-live.ts <devnetRpcUrl> <ownerKeypairFile> (devnet only)");
const dbHost = new URL(process.env.DATABASE_URL ?? "postgresql://missing").hostname;
if (!["localhost", "127.0.0.1"].includes(dbHost)) throw new Error("refusing to run against a non-local database");

// The server code reads its executor key and networks from the environment. This key exists only in this process.
const executor = Keypair.generate();
process.env.SWIG_EXECUTOR_KEY = JSON.stringify(Array.from(executor.secretKey));
process.env.COPY_AUTOMATION_NETWORKS = "devnet";

const SOL = 1_000_000_000n;
const link = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) failed = true; };

async function main() {
  const { runCopyAutomation } = await import("../src/lib/swig/executor");
  const { db } = await import("../src/lib/server/db");
  const connection = new Connection(rpcUrl, "confirmed");
  if ((await connection.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("Not devnet: refusing to run");
  const owner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyFile, "utf8")) as number[]));
  const leader = Keypair.generate();
  const c = vaultContext("devnet", owner.publicKey)!;
  const step = async (name: string, ixs: TransactionInstruction[], signers: Keypair[]) => {
    const sig = await sendAndConfirmTransaction(connection, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
    console.log(`tx    ${name}: ${link(sig)}`);
    return sig;
  };
  const tokens = async (a: PublicKey) => BigInt((await connection.getTokenAccountBalance(a, "confirmed").catch(() => ({ value: { amount: "0" } }))).value.amount);
  /** Simulates an execute_buy signed by the executor and returns the error, or null if the program would accept it. */
  const simulateBuy = async (signal: string, mint: PublicKey, poolState: Awaited<ReturnType<typeof loadPoolState>>) => {
    const q = quoteExactIn(poolState!, "buy", SOL / 200n, 300)!;
    const swap = buildSwapIxs({ owner: c.vault, state: poolState!, side: "buy", amountIn: SOL / 200n, minOut: q.minOut }).find((ix) => ix.programId.equals(CPMM.devnet.programId))!;
    const fee = decodeFeeConfig((await connection.getAccountInfo(c.feeConfig, "confirmed"))!.data);
    const ix = buildExecuteBuy({
      c, executor: executor.publicKey, mint, signal: await signalId(signal), signalTs: BigInt(Math.floor(Date.now() / 1000)), amountIn: SOL / 200n, minOut: q.minOut,
      swapProgram: CPMM.devnet.programId, route: swap.keys.map((k) => ({ ...k, isSigner: false })), routeData: swap.data, treasury: fee.treasury,
    });
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: executor.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ix] }).compileToV0Message());
    tx.sign([executor]);
    const r = await connection.simulateTransaction(tx, { commitment: "confirmed" });
    const why = (r.value.logs ?? []).find((l) => /Error Code|already in use|failed/.test(l)) ?? JSON.stringify(r.value.err);
    return r.value.err ? why : null;
  };
  /** One run of the scheduled job. The public devnet RPC rate-limits bursts; in production the next minute's run
   *  simply tries again, so here a rate-limited run is retried after a pause. */
  const job = async () => {
    for (let i = 1; ; i++) {
      try {
        const r = await runCopyAutomation(Date.now());
        console.log(`      job run: ${JSON.stringify(r)}`);
        return r;
      } catch (e) {
        if (i >= 6 || !/rate limit/i.test((e as Error).message)) throw e;
        console.log(`      job run hit the RPC rate limit; retrying in ${5 * i}s`);
        await sleep(5_000 * i);
      }
    }
  };
  /** Runs the scheduled job until the leader's signal has an execution row (signals reach the RPC a few seconds late). */
  const runUntil = async (autoId: string, signal: string) => {
    for (let i = 0; i < 8; i++) {
      await job();
      const e = await db.copyExecution.findUnique({ where: { automationId_signalSignature: { automationId: autoId, signalSignature: signal } } });
      if (e) return e;
      await sleep(6_000);
    }
    return null;
  };
  const waitConfirmed = async (sig: string) => {
    for (let i = 0; i < 20; i++) {
      const s = (await connection.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
      if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return s.err === null;
      await sleep(2_000);
    }
    return false;
  };

  console.log(`Owner ${owner.publicKey.toBase58()}  vault ${c.vault.toBase58()}`);
  console.log(`Executor (this run only) ${executor.publicKey.toBase58()}  leader (this run only) ${leader.publicKey.toBase58()}`);

  // 1. Token, pool, vault, limits, executor; fee money for the executor and the leader.
  const mint = Keypair.generate();
  const ownerAta = getAssociatedTokenAddressSync(mint.publicKey, owner.publicKey);
  await step("token (no mint or freeze authority)", [
    SystemProgram.createAccount({ fromPubkey: owner.publicKey, newAccountPubkey: mint.publicKey, lamports: await connection.getMinimumBalanceForRentExemption(MINT_SIZE), space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
    createInitializeMint2Instruction(mint.publicKey, 6, owner.publicKey, null),
    createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, ownerAta, owner.publicKey, mint.publicKey),
    createMintToInstruction(mint.publicKey, ownerAta, owner.publicKey, 1_000_000_000_000n),
    createSetAuthorityInstruction(mint.publicKey, owner.publicKey, AuthorityType.MintTokens, null),
  ], [owner, mint]);
  const cfg = await pickCreateConfig(connection, mint.publicKey, "devnet");
  if (!cfg) throw new Error("no CPMM config allows pool creation");
  const { ixs: poolIxs, pool } = buildCreatePoolIxs({ owner: owner.publicKey, config: cfg, tokenMint: mint.publicKey, tokenProgram: TOKEN_PROGRAM_ID, solAmount: (6n * SOL) / 10n, tokenAmount: 500_000_000_000n });
  await step("CPMM pool, 0.6 SOL", poolIxs, [owner]);
  await sleep(4_000); // the pool opens one second after creation
  const poolAcc = await connection.getAccountInfo(pool, "confirmed");
  const poolState = async () => (await loadPoolState(connection, decodePool(pool, poolAcc!.data, "devnet")))!;

  const existing = await connection.getAccountInfo(c.vault, "confirmed");
  const wasPaused = existing ? decodeVault(existing.data).paused : false;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const policy = { maxBuy: SOL / 50n, dailyBuyCap: SOL / 20n, dailySellCount: 5, expiresAt: now + 86_400n, allowSells: true, sellFloorBps: 0, mintRules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY };
  await step("owner: vault, deposit 0.05 SOL, limits, authorise executor", [
    ...(existing ? [] : [buildCreateVault(c, owner.publicKey)]),
    ...(wasPaused ? [buildSetPaused(c, owner.publicKey, false)] : []),
    ...buildDepositSol(c, owner.publicKey, SOL / 20n),
    buildSetPolicy(c, owner.publicKey, policy),
    buildSetExecutor(c, owner.publicKey, executor.publicKey),
    buildSetTerms(c, owner.publicKey, MAX_FEE_BPS, 0), // stage C: accept the fee
    SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: executor.publicKey, lamports: 30_000_000 }),
    SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: leader.publicKey, lamports: 50_000_000 }),
  ], [owner]);

  try {
    await scenario();
  } finally {
    // Always: revoke the executor, unpause, withdraw the vault's SOL, return the throwaway keys' SOL.
    const v = decodeVault((await connection.getAccountInfo(c.vault, "confirmed"))!.data);
    const fix = [...(v.paused ? [buildSetPaused(c, owner.publicKey, false)] : []), ...(v.executor.equals(PublicKey.default) ? [] : [buildSetExecutor(c, owner.publicKey, PublicKey.default)])];
    if (fix.length) await step("cleanup: owner revokes the executor", fix, [owner]);
    const ownerWsol = getAssociatedTokenAddressSync(NATIVE_MINT, owner.publicKey);
    const vaultWsol = await tokens(c.wsolAta);
    if (vaultWsol > 0n) await step("owner withdraws all vault SOL", [...buildWithdraw(c, owner.publicKey, NATIVE_MINT, vaultWsol), createCloseAccountInstruction(ownerWsol, owner.publicKey, owner.publicKey)], [owner]);
    check("the vault holds no SOL after the owner's withdrawal", (await tokens(c.wsolAta)) === 0n);
    for (const [name, k] of [["executor", executor], ["leader", leader]] as const) {
      const left = await connection.getBalance(k.publicKey, "confirmed");
      if (left > 5_000) await step(`${name} returns leftover SOL`, [SystemProgram.transfer({ fromPubkey: k.publicKey, toPubkey: owner.publicKey, lamports: left - 5_000 })], [k]);
    }
    console.log(`\nToken ${mint.publicKey.toBase58()}  pool ${pool.toBase58()}`);
  }
  console.log(failed ? "\nEXECUTOR RUN FAILED" : "\nEXECUTOR RUN OK");
  await db.$disconnect();
  if (failed) process.exit(1);

  async function scenario() {
  // The app's database rows, as the API creates them after the owner signs (src/app/api/copy-trade/automation).
  const user = await db.user.create({ data: {} });
  await db.wallet.create({ data: { address: owner.publicKey.toBase58(), userId: user.id, verifiedAt: new Date() } });
  await db.copyFollow.create({ data: { userId: user.id, address: leader.publicKey.toBase58(), label: "devnet leader", network: "devnet", sizing: "fixed", fixedLamports: SOL / 200n, maxLamports: SOL / 50n, slippageBps: 300, copySells: true } });
  const auto = await db.copyAutomation.create({
    data: {
      userId: user.id, network: "devnet", kind: "VAULT", ownerWallet: owner.publicKey.toBase58(), swigAddress: c.vault.toBase58(), walletAddress: c.vault.toBase58(),
      executor: executor.publicKey.toBase58(), dailyCapLamports: SOL / 20n, maxTradeLamports: SOL / 50n, maxImpactBps: 300, enabled: true,
      enabledAt: new Date(Date.now() - 5_000), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000),
    },
  });

  // 2. The leader buys; the scheduled job copies it.
  console.log("\n## Copy a buy");
  // The executor screens every buy (src/lib/copy-trade/screens.ts): SOL-side liquidity and pool age. Run 49968342843
  // was skipped with lowLiquidity (a 0.3 SOL pool). Meet the screens as they are; never lower them.
  const screen = SCREEN_DEFAULTS.devnet;
  let s = await poolState();
  check(`the pool holds at least the screen's ${Number(screen.minLiquidityLamports) / 1e9} SOL`, s.reserveSol >= screen.minLiquidityLamports);
  const ageWait = Number(s.pool.openTime) + screen.minPoolAgeSec + 30 - Math.floor(Date.now() / 1000);
  if (ageWait > 0) {
    console.log(`      waiting ${ageWait} s: the screen skips pools younger than ${screen.minPoolAgeSec / 60} minutes`);
    await sleep(ageWait * 1000);
  }
  s = await poolState();
  const lq = quoteExactIn(s, "buy", SOL / 100n, 300)!;
  const leaderBuy = await step("leader buys 0.01 SOL of the token", buildSwapIxs({ owner: leader.publicKey, state: s, side: "buy", amountIn: SOL / 100n, minOut: lq.minOut }), [leader]);
  const out = vaultAta(c.vault, mint.publicKey);
  const buy = await runUntil(auto.id, leaderBuy);
  check("job claimed the leader's buy signal", !!buy);
  console.log(`      execution: ${buy?.status} ${buy?.reason ?? ""} ${buy?.signature ? link(buy.signature) : ""}`);
  check("job sent a buy of exactly the follow's 0.005 SOL", buy?.status === "SENT" && buy.side === "buy" && buy.lamports === SOL / 200n);
  const buyOk = !!buy?.signature && (await waitConfirmed(buy.signature));
  check("the executor's buy is confirmed on devnet with no error", buyOk);
  const bought = await tokens(out);
  check("the tokens landed in the vault (not in the executor's wallet)", bought > 0n && (await tokens(getAssociatedTokenAddressSync(mint.publicKey, executor.publicKey))) === 0n);

  // 3. Replay protection.
  console.log("\n## Replay");
  const again = await job();
  const rows = await db.copyExecution.count({ where: { automationId: auto.id, signalSignature: leaderBuy } });
  check("running the job again does not copy the same signal twice", rows === 1 && "runs" in again && again.runs.every((r) => r.sent === 0));
  const replay = await simulateBuy(leaderBuy, mint.publicKey, await poolState());
  console.log(`      execute_buy with the same signal: ${replay ?? "ACCEPTED"}`);
  check("the program refuses a second execution of the same signal", replay !== null);

  // 4. The leader sells everything; the job copies the sell.
  console.log("\n## Copy a sell");
  const leaderAta = getAssociatedTokenAddressSync(mint.publicKey, leader.publicKey);
  const held = await tokens(leaderAta);
  s = await poolState();
  const sq = quoteExactIn(s, "sell", held, 300)!;
  const wsolBefore = await tokens(c.wsolAta);
  const leaderSell = await step("leader sells 100%", buildSwapIxs({ owner: leader.publicKey, state: s, side: "sell", amountIn: held, minOut: sq.minOut }), [leader]);
  const sell = await runUntil(auto.id, leaderSell);
  console.log(`      execution: ${sell?.status} ${sell?.reason ?? ""} ${sell?.signature ? link(sell.signature) : ""}`);
  check("job sent a sell for the leader's exit", sell?.status === "SENT" && sell.side === "sell");
  check("the executor's sell is confirmed on devnet with no error", !!sell?.signature && (await waitConfirmed(sell.signature)));
  check("the vault sold its whole position and the SOL came back to the vault", (await tokens(out)) === 0n && (await tokens(c.wsolAta)) > wsolBefore);
  check("the position record is closed", (await connection.getAccountInfo(positionAddress(c.programId, c.vault, mint.publicKey), "confirmed")) === null);
  await job(); // confirms SENT rows
  const states = await db.copyExecution.findMany({ where: { automationId: auto.id }, select: { side: true, status: true } });
  console.log(`      rows: ${JSON.stringify(states)}`);
  check("the job marked both executions CONFIRMED after reading the chain", states.length === 2 && states.every((r) => r.status === "CONFIRMED"));

  // 5. Emergency stop and permission revocation, by the owner.
  console.log("\n## Pause and revoke");
  await step("owner pauses the vault", [buildSetPaused(c, owner.publicKey, true)], [owner]);
  await job();
  const stopped = await db.copyAutomation.findUniqueOrThrow({ where: { id: auto.id } });
  console.log(`      automation: enabled=${stopped.enabled} lastError=${stopped.lastError}`);
  check("the job stops the automation when the vault is paused", !stopped.enabled && /Stopped/.test(stopped.lastError ?? ""));
  const whilePaused = await simulateBuy(`paused-${now}`, mint.publicKey, await poolState());
  console.log(`      execute_buy while paused: ${whilePaused ?? "ACCEPTED"}`);
  check("the program refuses the executor while the vault is paused", whilePaused !== null);
  await step("owner resumes and revokes the executor", [buildSetPaused(c, owner.publicKey, false), buildSetExecutor(c, owner.publicKey, PublicKey.default)], [owner]);
  const afterRevoke = await simulateBuy(`revoked-${now}`, mint.publicKey, await poolState());
  console.log(`      execute_buy after revoke: ${afterRevoke ?? "ACCEPTED"}`);
  check("the program refuses the revoked executor", afterRevoke !== null);

  // 6. Clean-up (the finally block above): the owner withdraws; throwaway keys return their SOL.
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : e); process.exit(1); });
