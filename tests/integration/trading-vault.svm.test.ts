/**
 * The exact ozran-trading-vault binary deployed on devnet, run in LiteSVM with the real Raydium CPMM devnet binary,
 * driven by the same TypeScript builders the app and the server executor use (src/lib/vault/program.ts).
 * Binaries come from scripts/fetch-programs.ts (.cache/); the test is skipped when they are absent.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LiteSVM } from "litesvm";
import { address, getTransactionDecoder, lamports } from "@solana/kit";
import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import {
  AccountLayout, AuthorityType, MINT_SIZE, createSetAuthorityInstruction, MintLayout, NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction, createMintToInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { CPMM, buildCreatePoolIxs, buildSwapIxs, cpmmConfigAddress, decodeConfig as decodeCpmmConfig, decodePool, quoteExactIn, type PoolState } from "@/lib/solana/cpmm";
import {
  DISCRIMINATORS, MAX_FEE_BPS, RULE_NO_FREEZE_AUTHORITY, RULE_NO_MINT_AUTHORITY, buildClosePosition, buildCloseTokenAccount, buildCloseVault,
  buildCreateVault, buildDepositSol, buildExecuteBuy, buildExecuteExit, buildExecuteSell, buildSetExecutor, buildSetPaused, buildSetPolicy,
  buildSetTerms, buildWithdraw, decodePosition, decodeVault, feeOf, positionAddress, signalId, swapBudget, treasuryWsol, vaultAta, vaultContext,
} from "@/lib/vault/program";
import { checkVault, sellAmount } from "@/lib/vault/plan";

const C = (f: string) => path.resolve(__dirname, "../../.cache", f);
/** The deployed devnet binary; VAULT_SO points at a local build instead (e.g. before an upgrade is deployed). */
const VAULT_SO = process.env.VAULT_SO ? path.resolve(process.env.VAULT_SO) : C("trading_vault_devnet.so");
const ready = [VAULT_SO, C("cpmm_devnet.so"), C("cpmm_devnet_config.json")].every((f) => existsSync(f));
const SOL = 1_000_000_000n;
const T0 = 1_800_000_000n;

type Res = { ok: boolean; logs: string[] };
function send(svm: LiteSVM, ixs: TransactionInstruction[], payer: Keypair, ...signers: Keypair[]): Res {
  const tx = new Transaction().add(...ixs);
  tx.recentBlockhash = svm.latestBlockhash();
  tx.feePayer = payer.publicKey;
  tx.sign(payer, ...signers);
  const res = svm.sendTransaction(getTransactionDecoder().decode(tx.serialize()));
  const err = "err" in res && typeof res.err === "function" ? res.err() : null;
  const logs = "meta" in res && typeof res.meta === "function" ? res.meta().logs() : "logs" in res && typeof res.logs === "function" ? res.logs() : [];
  svm.expireBlockhash();
  return { ok: err === null || err === undefined, logs };
}
const must = (r: Res) => { if (!r.ok) throw new Error(`expected success:\n${r.logs.join("\n")}`); };
const refused = (r: Res, msg: RegExp) => { expect(r.ok, "expected a refusal").toBe(false); expect(r.logs.join("\n")).toMatch(msg); };
const acct = (svm: LiteSVM, k: PublicKey) => { const a = svm.getAccount(address(k.toBase58())); return a.exists ? Uint8Array.from(a.data) : null; };
const tokens = (svm: LiteSVM, k: PublicKey) => { const a = acct(svm, k); return a ? AccountLayout.decode(Buffer.from(a)).amount : 0n; };
const setAccount = (svm: LiteSVM, k: PublicKey, owner: PublicKey, data: Uint8Array, lam = SOL) =>
  svm.setAccount({ address: address(k.toBase58()), programAddress: address(owner.toBase58()), lamports: lamports(lam), data, executable: false, space: BigInt(data.length) } as never);

function poolState(svm: LiteSVM, poolAddr: PublicKey): PoolState {
  const pool = decodePool(poolAddr, acct(svm, poolAddr)!, "devnet");
  const vault = (k: PublicKey) => Buffer.from(acct(svm, k)!).readBigUInt64LE(64);
  const reserve0 = vault(pool.vault0) - pool.reservedFees0, reserve1 = vault(pool.vault1) - pool.reservedFees1;
  const solIs0 = pool.mint0.equals(NATIVE_MINT);
  return { pool, config: decodeCpmmConfig(pool.config, acct(svm, pool.config)!, "devnet"), reserve0, reserve1, reserveSol: solIs0 ? reserve0 : reserve1, reserveToken: solIs0 ? reserve1 : reserve0, solIs0 };
}

describe.skipIf(!ready)("trading vault (deployed devnet binary, stage C) with a real CPMM pool (LiteSVM)", () => {
  it("buys and sells for the vault within its limits; the owner keeps control", async () => {
    const owner = Keypair.generate(), executor = Keypair.generate(), creator = Keypair.generate();
    const c = vaultContext("devnet", owner.publicKey)!;
    const svm = new LiteSVM();
    svm.addProgramFromFile(address(c.programId.toBase58()), VAULT_SO);
    svm.addProgramFromFile(address(CPMM.devnet.programId.toBase58()), C("cpmm_devnet.so"));
    for (const a of JSON.parse(readFileSync(C("cpmm_devnet_config.json"), "utf8")) as { address: string; owner: string; lamports: number; data: string }[]) {
      setAccount(svm, new PublicKey(a.address), new PublicKey(a.owner), Uint8Array.from(Buffer.from(a.data, "base64")), BigInt(a.lamports));
    }
    const mintData = Buffer.alloc(MINT_SIZE);
    MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: NATIVE_MINT, supply: 0n, decimals: 9, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: NATIVE_MINT }, mintData);
    setAccount(svm, NATIVE_MINT, TOKEN_PROGRAM_ID, Uint8Array.from(mintData));
    // OZRAN's devnet config, as created on devnet (admin = deployer; swap program = CPMM).
    const [, bump] = PublicKey.findProgramAddressSync([Buffer.from("config"), c.admin.toBuffer()], c.programId);
    const cfg = Buffer.concat([Buffer.from(DISCRIMINATORS.Config), c.admin.toBuffer(), Buffer.from([0]), Buffer.alloc(256), CPMM.devnet.programId.toBuffer(), Buffer.alloc(32), NATIVE_MINT.toBuffer(), Buffer.from([bump])]);
    setAccount(svm, c.config, c.programId, Uint8Array.from(cfg));
    // Stage C: the config's fee, as set by the admin (0.3 %), and the treasury's WSOL account.
    const treasury = Keypair.generate().publicKey, FEE = 30;
    const [, feeBump] = PublicKey.findProgramAddressSync([Buffer.from("fee"), c.config.toBuffer()], c.programId);
    const feeCfg = Buffer.concat([Buffer.from(DISCRIMINATORS.FeeConfig), c.config.toBuffer(), treasury.toBuffer(), Buffer.from([FEE, 0]), Buffer.from([feeBump])]);
    setAccount(svm, c.feeConfig, c.programId, Uint8Array.from(feeCfg));
    const clock = svm.getClock(); clock.unixTimestamp = T0; svm.setClock(clock);
    for (const k of [owner, executor, creator]) svm.airdrop(address(k.publicKey.toBase58()), lamports(50n * SOL));

    // A token with no authorities left, and a SOL pool for it.
    const mint = Keypair.generate();
    const creatorAta = getAssociatedTokenAddressSync(mint.publicKey, creator.publicKey);
    must(send(svm, [
      SystemProgram.createAccount({ fromPubkey: creator.publicKey, newAccountPubkey: mint.publicKey, lamports: Number(svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE))), space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
      createInitializeMint2Instruction(mint.publicKey, 6, creator.publicKey, null),
      createAssociatedTokenAccountIdempotentInstruction(creator.publicKey, creatorAta, creator.publicKey, mint.publicKey),
      createMintToInstruction(mint.publicKey, creatorAta, creator.publicKey, 1_000_000_000_000n),
      createSetAuthorityInstruction(mint.publicKey, creator.publicKey, AuthorityType.MintTokens, null),
    ], creator, mint));
    const cpmmCfg = decodeCpmmConfig(cpmmConfigAddress(0, "devnet"), acct(svm, cpmmConfigAddress(0, "devnet"))!, "devnet");
    const { ixs: poolIxs, pool } = buildCreatePoolIxs({ owner: creator.publicKey, config: cpmmCfg, tokenMint: mint.publicKey, tokenProgram: TOKEN_PROGRAM_ID, solAmount: 10n * SOL, tokenAmount: 500_000_000_000n });
    must(send(svm, poolIxs, creator));
    svm.warpToSlot(svm.getClock().slot + 10n);
    const now = T0 + 60n;
    const clk = svm.getClock(); clk.unixTimestamp = now; svm.setClock(clk);

    // Owner: create the vault, deposit 1 SOL, sign the limits, authorise the executor. One transaction.
    const policy = { maxBuy: SOL / 10n, dailyBuyCap: (3n * SOL) / 10n, dailySellCount: 5, expiresAt: now + 7n * 86_400n, allowSells: true, sellFloorBps: 0, mintRules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY };
    must(send(svm, [buildCreateVault(c, owner.publicKey), ...buildDepositSol(c, owner.publicKey, SOL), buildSetPolicy(c, owner.publicKey, policy), buildSetExecutor(c, owner.publicKey, executor.publicKey)], owner));
    must(send(svm, [createAssociatedTokenAccountIdempotentInstruction(executor.publicKey, treasuryWsol(treasury), treasury, NATIVE_MINT)], executor));
    const v0 = decodeVault(acct(svm, c.vault)!);
    expect(checkVault(v0, { owner: owner.publicKey, config: c.config, executor: executor.publicKey, nowSec: Number(now) })).toMatchObject({ ok: true, allowSells: true });
    expect(tokens(svm, c.wsolAta)).toBe(SOL);

    // Executor: what src/lib/vault/executor.ts sends for a copied buy and sell.
    const out = vaultAta(c.vault, mint.publicKey);
    const route = (side: "buy" | "sell", amountIn: bigint, minOut: bigint) => {
      const swap = buildSwapIxs({ owner: c.vault, state: poolState(svm, pool), side, amountIn, minOut }).find((ix) => ix.programId.equals(CPMM.devnet.programId))!;
      return { route: swap.keys.map((k) => ({ ...k, isSigner: false })), routeData: swap.data };
    };
    // Like the server: the swap gets the budget minus room for the fee.
    const buy = async (sig: string, amountIn: bigint, ts = now) => {
      const swapIn = swapBudget(amountIn, FEE);
      const q = quoteExactIn(poolState(svm, pool), "buy", swapIn, 100)!;
      return send(svm, [
        createAssociatedTokenAccountIdempotentInstruction(executor.publicKey, out, c.vault, mint.publicKey),
        buildExecuteBuy({ c, executor: executor.publicKey, mint: mint.publicKey, signal: await signalId(sig), signalTs: ts, amountIn, minOut: q.minOut, swapProgram: CPMM.devnet.programId, treasury, ...route("buy", swapIn, q.minOut) }),
      ], executor);
    };
    const sell = async (sig: string, shareBps: number, exit = false) => {
      const pos = decodePosition(acct(svm, positionAddress(c.programId, c.vault, mint.publicKey))!);
      const amountIn = sellAmount(pos.amount, shareBps, tokens(svm, out))!;
      const q = quoteExactIn(poolState(svm, pool), "sell", amountIn, 100)!;
      const build = exit ? buildExecuteExit : buildExecuteSell;
      return send(svm, [build({ c, executor: executor.publicKey, mint: mint.publicKey, signal: await signalId(sig), signalTs: now, shareBps, minOut: q.minOut - feeOf(q.minOut, FEE), positionPayer: pos.payer, swapProgram: CPMM.devnet.programId, treasury, ...route("sell", amountIn, q.minOut) })], executor);
    };

    // Before the owner accepts the terms, nothing executes.
    refused(await buy("leader-buy-0", SOL / 10n), /AccountNotInitialized|terms/);
    // An owner who accepts less than the config's fee is still refused.
    must(send(svm, [buildSetTerms(c, owner.publicKey, FEE - 1, 0)], owner));
    refused(await buy("leader-buy-0", SOL / 10n), /Error Code: FeeNotAccepted/);
    must(send(svm, [buildSetTerms(c, owner.publicKey, MAX_FEE_BPS, 0)], owner));

    must(await buy("leader-buy-1", SOL / 10n));
    const got = tokens(svm, out);
    expect(got).toBeGreaterThan(0n);
    const swap1 = swapBudget(SOL / 10n, FEE);
    expect(tokens(svm, c.wsolAta)).toBe(SOL - swap1 - feeOf(swap1, FEE));
    expect(tokens(svm, treasuryWsol(treasury))).toBe(feeOf(swap1, FEE));
    refused(await buy("leader-buy-1", SOL / 10n), /already in use/); // replay
    refused(await buy("leader-buy-old", SOL / 10n, now - 121n), /Error Code: StaleSignal/);
    refused(await buy("leader-buy-big", SOL / 10n + 1n), /Error Code: OverLimit/);
    must(await buy("leader-buy-2", SOL / 10n));
    must(await buy("leader-buy-3", SOL / 10n));
    refused(await buy("leader-buy-4", SOL / 10n), /Error Code: OverLimit/); // 0.3 SOL a day

    // Leader sells a fifth: the vault follows, and the treasury receives 0.3 % of the proceeds.
    const w1 = tokens(svm, c.wsolAta), t1 = tokens(svm, treasuryWsol(treasury));
    must(await sell("leader-sell-1", 2_000));
    const net = tokens(svm, c.wsolAta) - w1, paid = tokens(svm, treasuryWsol(treasury)) - t1;
    expect(net).toBeGreaterThan(0n);
    expect(paid).toBe(((net + paid) * 30n) / 10_000n);
    // Self-exits (take-profit / stop-loss): off until the owner signs a floor; a +50 % floor is not reached; a −30 %
    // floor lets the executor sell part of it without a leader signal.
    refused(await sell("exit-1", 2_000, true), /Error Code: ExitsOff/);
    must(send(svm, [buildSetTerms(c, owner.publicKey, MAX_FEE_BPS, 15_000)], owner));
    refused(await sell("exit-2", 2_000, true), /Error Code: FloorNotMet/);
    must(send(svm, [buildSetTerms(c, owner.publicKey, MAX_FEE_BPS, 7_000)], owner));
    must(await sell("exit-3", 2_000, true));
    must(await sell("leader-sell-2", 10_000));
    expect(tokens(svm, out)).toBe(0n);
    expect(acct(svm, positionAddress(c.programId, c.vault, mint.publicKey))).toBeNull();
    expect(decodeVault(acct(svm, c.vault)!).openPositions).toBe(0);

    // A hostile route that sends the output to the executor is reverted by the program.
    must(send(svm, [createAssociatedTokenAccountIdempotentInstruction(executor.publicKey, getAssociatedTokenAddressSync(mint.publicKey, executor.publicKey), executor.publicKey, mint.publicKey)], executor));
    const clk2 = svm.getClock(); clk2.unixTimestamp = now + 86_400n; svm.setClock(clk2);
    const q = quoteExactIn(poolState(svm, pool), "buy", SOL / 10n, 100)!;
    const r = route("buy", SOL / 10n, 1n);
    r.route[5] = { pubkey: getAssociatedTokenAddressSync(mint.publicKey, executor.publicKey), isSigner: false, isWritable: true };
    refused(send(svm, [buildExecuteBuy({ c, executor: executor.publicKey, mint: mint.publicKey, signal: await signalId("evil"), signalTs: now + 86_400n, amountIn: SOL / 10n, minOut: q.minOut, swapProgram: CPMM.devnet.programId, treasury, ...r })], executor), /Error Code: (MinOutNotMet|OverSpent)/);
    // The fee can only go to the treasury in the config: the executor's own WSOL account is refused.
    must(send(svm, [createAssociatedTokenAccountIdempotentInstruction(executor.publicKey, treasuryWsol(executor.publicKey), executor.publicKey, NATIVE_MINT)], executor));
    const swapE = swapBudget(SOL / 20n, FEE);
    const qe = quoteExactIn(poolState(svm, pool), "buy", swapE, 100)!;
    refused(send(svm, [buildExecuteBuy({ c, executor: executor.publicKey, mint: mint.publicKey, signal: await signalId("fee-thief"), signalTs: now + 86_400n, amountIn: SOL / 20n, minOut: qe.minOut, swapProgram: CPMM.devnet.programId, treasury: executor.publicKey, ...route("buy", swapE, qe.minOut) })], executor), /ConstraintAssociated|ConstraintTokenOwner|Error Code/);

    // The owner stops automation from managing a token: the record closes, the tokens stay in the vault.
    must(await buy("leader-buy-6", SOL / 20n, now + 86_400n));
    const pos6 = decodePosition(acct(svm, positionAddress(c.programId, c.vault, mint.publicKey))!);
    refused(send(svm, [buildClosePosition(c, executor.publicKey, mint.publicKey, pos6.payer)], executor), /./);
    must(send(svm, [buildClosePosition(c, owner.publicKey, mint.publicKey, pos6.payer)], owner));
    expect(acct(svm, positionAddress(c.programId, c.vault, mint.publicKey))).toBeNull();
    expect(tokens(svm, out)).toBe(pos6.amount);
    expect(decodeVault(acct(svm, c.vault)!).openPositions).toBe(0);
    must(send(svm, buildWithdraw(c, owner.publicKey, mint.publicKey, pos6.amount), owner));

    // Owner pauses: the executor stops; the owner still withdraws everything and closes up.
    must(send(svm, [buildSetPaused(c, owner.publicKey, true)], owner));
    refused(await buy("leader-buy-5", SOL / 10n, now + 86_400n), /Error Code: ExecutionPaused/);
    const wsolLeft = tokens(svm, c.wsolAta);
    must(send(svm, [...buildWithdraw(c, owner.publicKey, NATIVE_MINT, wsolLeft), buildCloseTokenAccount(c, owner.publicKey, NATIVE_MINT), buildCloseTokenAccount(c, owner.publicKey, mint.publicKey), buildCloseVault(c, owner.publicKey)], owner));
    expect(tokens(svm, getAssociatedTokenAddressSync(NATIVE_MINT, owner.publicKey))).toBe(wsolLeft);
    expect(acct(svm, c.vault)).toBeNull();
    // The executor could never withdraw: the program only pays the owner's own account.
    refused(send(svm, buildWithdraw(c, executor.publicKey, NATIVE_MINT, 1n), executor), /./);
  });
});
