/**
 * The Swig automation model (docs/TRADING_VAULT_DESIGN.md, option 5a) against the REAL Swig program binary in LiteSVM.
 * The binary is fetched from mainnet into .cache/ by scripts/fetch-programs.ts (the test is skipped when it is absent).
 * Checks the properties the design relies on, adversarially:
 *  - the executor can spend SOL only up to the recurring cap, and the cap resets after the window;
 *  - the executor can never lower a token balance (no token limit is granted);
 *  - the executor cannot call a program outside its list;
 *  - the owner can always withdraw, and revoking the executor stops it at once.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LiteSVM } from "litesvm";
import { address, getTransactionDecoder, lamports } from "@solana/kit";
import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction, createInitializeMint2Instruction, createMintToInstruction, createTransferInstruction,
  getAssociatedTokenAddressSync, MINT_SIZE, TOKEN_PROGRAM_ID, AccountLayout, MintLayout, NATIVE_MINT, createSyncNativeInstruction,
  createSetAuthorityInstruction, AuthorityType, createApproveInstruction, createCloseAccountInstruction,
} from "@solana/spl-token";
import { Actions, Swig, createEd25519AuthorityInfo, getAddAuthorityInstructions } from "@swig-wallet/classic";
import {
  SWIG_PROGRAM_ID, buildCreateWallet, buildDeposit, buildExecutorSign, buildGrantExecutor, buildRevokeExecutor, buildWithdrawSol,
  checkAutomationRoles, executorRole, validatePolicy, walletAddress,
} from "@/lib/swig/automation";

const SWIG = path.resolve(__dirname, "../../.cache/swig.so");
const SQUADS = path.resolve(__dirname, "../../.cache/squads_v4.so");
const ready = existsSync(SWIG) && existsSync(SQUADS);
const SOL = 1_000_000_000n;
/** SwigAuthenticateError::PermissionDeniedMissingPermission (3006). */
const MISSING_PERMISSION = /custom program error: 0xbbe/;
/** SolRecurringLimit refusal: the window's allowance is used up (the wallet itself holds enough SOL). */
const LIMIT_REACHED = /swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB failed: insufficient funds/;

function setup() {
  const svm = new LiteSVM();
  svm.addProgramFromFile(address(SWIG_PROGRAM_ID), SWIG);
  svm.addProgramFromFile(address("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf"), SQUADS); // stands in for "some other program"
  const owner = Keypair.generate(), executor = Keypair.generate(), attacker = Keypair.generate();
  // LiteSVM ships the token programs but not the native (WSOL) mint account: add it as it is on every cluster.
  const mintData = Buffer.alloc(MINT_SIZE);
  MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: NATIVE_MINT, supply: 0n, decimals: 9, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: NATIVE_MINT }, mintData);
  svm.setAccount({ address: address(NATIVE_MINT.toBase58()), programAddress: address(TOKEN_PROGRAM_ID.toBase58()), lamports: lamports(1_000_000_000n), data: Uint8Array.from(mintData), executable: false, space: BigInt(MINT_SIZE) } as never);
  for (const k of [owner, executor]) svm.airdrop(address(k.publicKey.toBase58()), lamports(20n * SOL));
  return { svm, owner, executor, attacker };
}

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

function loadSwig(svm: LiteSVM, swigAddress: PublicKey) {
  const a = svm.getAccount(address(swigAddress.toBase58()));
  if (!a.exists) throw new Error("swig account missing");
  return Swig.fromRawAccountData(swigAddress, Uint8Array.from(a.data));
}
const balance = (svm: LiteSVM, k: PublicKey) => svm.getBalance(address(k.toBase58())) ?? 0n;
const tokenBalance = (svm: LiteSVM, k: PublicKey) => {
  const a = svm.getAccount(address(k.toBase58()));
  return a.exists ? AccountLayout.decode(Buffer.from(a.data)).amount : 0n;
};

async function walletWithExecutor(dailyCap = SOL / 2n) {
  const env = setup();
  const { svm, owner, executor } = env;
  const id = Uint8Array.from(Keypair.generate().publicKey.toBytes());
  const { swigAddress, ixs } = await buildCreateWallet(owner.publicKey, id);
  must(send(svm, ixs, owner));
  let swig = loadSwig(svm, swigAddress);
  must(send(svm, await buildDeposit(swig, owner.publicKey, 3n * SOL), owner));
  must(send(svm, await buildGrantExecutor(swig, owner.publicKey, executor.publicKey, { dailyCapLamports: dailyCap, windowSlots: 1_000n }, "mainnet"), owner));
  swig = loadSwig(svm, swigAddress);
  return { ...env, swig, swigAddress, wallet: await walletAddress(swig) };
}

describe("automation policy", () => {
  it("rejects caps that are zero or above the app's ceiling", () => {
    expect(validatePolicy({ dailyCapLamports: 0n })).toBe("capZero");
    expect(validatePolicy({ dailyCapLamports: 6n * SOL })).toBe("capTooHigh");
    expect(validatePolicy({ dailyCapLamports: SOL, windowSlots: 10n })).toBe("window");
    expect(validatePolicy({ dailyCapLamports: SOL })).toBeNull();
  });
});

describe.skipIf(!ready)("Swig executor role in LiteSVM (real Swig program)", () => {
  it("lets the executor spend SOL only up to the recurring cap, and the cap resets after the window", async () => {
    const { svm, executor, attacker, swig, wallet } = await walletWithExecutor(SOL / 2n);
    expect(executorRole(swig, executor.publicKey)).not.toBeNull();
    expect(checkAutomationRoles(swig, executor.publicKey, executor.publicKey, "mainnet")).toEqual({ ok: false, reason: "ownerNotRoot" });
    expect(checkAutomationRoles(swig, wallet, executor.publicKey, "mainnet").ok).toBe(false);
    const pay = (n: bigint) => SystemProgram.transfer({ fromPubkey: wallet, toPubkey: attacker.publicKey, lamports: n });

    must(send(svm, await buildExecutorSign(swig, executor.publicKey, [pay(SOL / 5n)]), executor));
    must(send(svm, await buildExecutorSign(swig, executor.publicKey, [pay(SOL / 5n)]), executor));
    const over = send(svm, await buildExecutorSign(swig, executor.publicKey, [pay(SOL / 5n)]), executor);
    expect(over.ok, "third payment would exceed 0.5 SOL in the window").toBe(false);
    expect(over.logs.join("\n")).toMatch(LIMIT_REACHED);
    expect(balance(svm, attacker.publicKey)).toBe((2n * SOL) / 5n);

    svm.warpToSlot(svm.getClock().slot + 1_200n);
    must(send(svm, await buildExecutorSign(swig, executor.publicKey, [pay(SOL / 5n)]), executor));
    expect(balance(svm, attacker.publicKey)).toBe((3n * SOL) / 5n);
  });

  it("never lets the executor lower a token balance", async () => {
    const { svm, owner, executor, attacker, swig, wallet } = await walletWithExecutor();
    const mint = Keypair.generate();
    must(send(svm, [
      SystemProgram.createAccount({ fromPubkey: owner.publicKey, newAccountPubkey: mint.publicKey, lamports: Number(svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE))), space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
      createInitializeMint2Instruction(mint.publicKey, 6, owner.publicKey, null),
    ], owner, mint));
    const walletAta = getAssociatedTokenAddressSync(mint.publicKey, wallet, true);
    const attackerAta = getAssociatedTokenAddressSync(mint.publicKey, attacker.publicKey);
    must(send(svm, [
      createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, walletAta, wallet, mint.publicKey),
      createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, attackerAta, attacker.publicKey, mint.publicKey),
      createMintToInstruction(mint.publicKey, walletAta, owner.publicKey, 1_000_000n),
    ], owner));
    const steal = send(svm, await buildExecutorSign(swig, executor.publicKey, [createTransferInstruction(walletAta, attackerAta, wallet, 1n)]), executor);
    expect(steal.ok, "a token transfer must be refused").toBe(false);
    expect(steal.logs.join("\n")).toMatch(MISSING_PERMISSION);
    expect(tokenBalance(svm, walletAta)).toBe(1_000_000n);
    expect(tokenBalance(svm, attackerAta)).toBe(0n);
  });

  it("lets the executor do a buy's SOL side (wrap SOL, spend WSOL) only up to the cap", async () => {
    const { svm, owner, executor, attacker, swig, wallet } = await walletWithExecutor(SOL / 2n);
    const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, wallet, true);
    const pool = getAssociatedTokenAddressSync(NATIVE_MINT, attacker.publicKey); // stands in for the AMM's vault
    must(send(svm, [createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, pool, attacker.publicKey, NATIVE_MINT)], owner));
    const buy = (n: bigint) => [
      createAssociatedTokenAccountIdempotentInstruction(wallet, wsol, wallet, NATIVE_MINT),
      SystemProgram.transfer({ fromPubkey: wallet, toPubkey: wsol, lamports: n }),
      createSyncNativeInstruction(wsol),
      createTransferInstruction(wsol, pool, wallet, n), // the swap's debit of the user's WSOL
    ];
    must(send(svm, await buildExecutorSign(swig, executor.publicKey, buy(SOL / 5n)), executor));
    must(send(svm, await buildExecutorSign(swig, executor.publicKey, buy(SOL / 5n)), executor));
    const over = send(svm, await buildExecutorSign(swig, executor.publicKey, buy(SOL / 5n)), executor);
    expect(over.ok, "a third 0.2 SOL buy exceeds the 0.5 SOL window").toBe(false);
    expect(tokenBalance(svm, pool)).toBe((2n * SOL) / 5n);
  });

  it("refuses SetAuthority, Approve and CloseAccount on the wallet's token accounts", async () => {
    const { svm, executor, attacker, swig, wallet } = await walletWithExecutor();
    const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, wallet, true);
    must(send(svm, await buildExecutorSign(swig, executor.publicKey, [
      createAssociatedTokenAccountIdempotentInstruction(wallet, wsol, wallet, NATIVE_MINT),
      SystemProgram.transfer({ fromPubkey: wallet, toPubkey: wsol, lamports: SOL / 10n }),
      createSyncNativeInstruction(wsol),
    ]), executor));
    for (const ix of [
      createSetAuthorityInstruction(wsol, wallet, AuthorityType.AccountOwner, attacker.publicKey),
      createSetAuthorityInstruction(wsol, wallet, AuthorityType.CloseAccount, attacker.publicKey),
      createApproveInstruction(wsol, attacker.publicKey, wallet, 1n),
      createCloseAccountInstruction(wsol, attacker.publicKey, wallet),
    ]) {
      const r = send(svm, await buildExecutorSign(swig, executor.publicKey, [ix]), executor);
      expect(r.ok, `instruction ${ix.data[0]} must be refused`).toBe(false);
    }
    expect(tokenBalance(svm, wsol)).toBe(SOL / 10n);
    expect(balance(svm, attacker.publicKey)).toBe(0n);
    // Even closing back to the wallet itself is refused, so the executor strips unwrap/close steps (see plan.ts).
    const selfClose = send(svm, await buildExecutorSign(swig, executor.publicKey, [createCloseAccountInstruction(wsol, wallet, wallet)]), executor);
    expect(selfClose.ok).toBe(false);
  });

  it("verifies the on-chain roles: the app's grant passes, a hand-made all-powerful role does not", async () => {
    const { svm, owner, executor, swigAddress } = await walletWithExecutor(SOL / 2n);
    const swig = loadSwig(svm, swigAddress);
    expect(checkAutomationRoles(swig, owner.publicKey, executor.publicKey, "mainnet")).toEqual({ ok: true, dailyCapLamports: SOL / 2n, windowSlots: 1_000n });
    expect(checkAutomationRoles(swig, owner.publicKey, Keypair.generate().publicKey, "mainnet")).toEqual({ ok: false, reason: "noExecutorRole" });
    // The owner (or anyone tricking them) grants a second key full power: the server must refuse to automate it.
    const rogue = Keypair.generate();
    must(send(svm, await getAddAuthorityInstructions(swig, swig.findRolesByEd25519SignerPk(owner.publicKey)[0].id, createEd25519AuthorityInfo(rogue.publicKey), Actions.set().all().get(), { payer: owner.publicKey }), owner));
    expect(checkAutomationRoles(loadSwig(svm, swigAddress), owner.publicKey, rogue.publicKey, "mainnet")).toEqual({ ok: false, reason: "executorTooPowerful" });
    // A role with SOL spend but no WSOL limit (or a different one) is not the app's model either.
    const half = Keypair.generate();
    must(send(svm, await getAddAuthorityInstructions(loadSwig(svm, swigAddress), swig.findRolesByEd25519SignerPk(owner.publicKey)[0].id, createEd25519AuthorityInfo(half.publicKey), Actions.set().programCurated().solRecurringLimit({ recurringAmount: SOL / 2n, window: 1_000n }).get(), { payer: owner.publicKey }), owner));
    expect(checkAutomationRoles(loadSwig(svm, swigAddress), owner.publicKey, half.publicKey, "mainnet")).toEqual({ ok: false, reason: "wsolMismatch" });
  });

  it("refuses a program outside the executor's list", async () => {
    const { svm, executor, swig, wallet } = await walletWithExecutor();
    const foreign = { programId: new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf"), keys: [{ pubkey: wallet, isSigner: true, isWritable: true }], data: Buffer.from([0]) } as TransactionInstruction;
    const r = send(svm, await buildExecutorSign(swig, executor.publicKey, [foreign]), executor);
    expect(r.ok).toBe(false);
    expect(r.logs.join("\n")).toMatch(MISSING_PERMISSION);
    expect(r.logs.join("\n")).not.toMatch(/Program SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf invoke/);
  });

  it("lets the owner withdraw at any time, and revoking stops the executor at once", async () => {
    const { svm, owner, executor, attacker, swigAddress, wallet } = await walletWithExecutor();
    let swig = loadSwig(svm, swigAddress);
    const before = balance(svm, owner.publicKey);
    must(send(svm, await buildWithdrawSol(swig, owner.publicKey, SOL), owner));
    expect(balance(svm, owner.publicKey) - before).toBeGreaterThan(SOL - 100_000n);

    // Prepare a payment with the role while it still exists, then revoke and send it: the chain must refuse it.
    const prepared = await buildExecutorSign(swig, executor.publicKey, [SystemProgram.transfer({ fromPubkey: wallet, toPubkey: attacker.publicKey, lamports: SOL / 10n })]);
    must(send(svm, await buildRevokeExecutor(swig, owner.publicKey, executor.publicKey), owner));
    expect(send(svm, prepared, executor).ok, "revoked role is refused on-chain").toBe(false);
    swig = loadSwig(svm, swigAddress);
    expect(executorRole(swig, executor.publicKey)).toBeNull();
    await expect(buildExecutorSign(swig, executor.publicKey, [])).rejects.toThrow(/not enabled/);
    expect(balance(svm, attacker.publicKey)).toBe(0n);
    expect(balance(svm, wallet)).toBeGreaterThan(SOL);
  });
});
