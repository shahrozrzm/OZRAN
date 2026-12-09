/**
 * End to end, on real program binaries in LiteSVM: the copy-trading executor buys a token for a Swig wallet through
 * a real Raydium CPMM pool (the devnet route), using exactly the instructions the server builds and checks.
 * Programs come from scripts/fetch-programs.ts (.cache/); the test is skipped when they are absent.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LiteSVM } from "litesvm";
import { address, getTransactionDecoder, lamports } from "@solana/kit";
import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import {
  AccountLayout, MINT_SIZE, MintLayout, NATIVE_MINT, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction, createMintToInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Swig } from "@swig-wallet/classic";
import { CPMM, buildCreatePoolIxs, buildSwapIxs, cpmmConfigAddress, decodeConfig, decodePool, quoteExactIn, type PoolState } from "@/lib/solana/cpmm";
import { SWIG_PROGRAM_ID, automationSwigId, buildCreateWallet, buildDeposit, buildExecutorSign, buildGrantExecutor, buildWithdrawToken, checkAutomationRoles, executorPrograms, walletAddress } from "@/lib/swig/automation";
import { checkBuyInstructions, checkSimulatedBuy, stripForSwig } from "@/lib/swig/plan";

const C = (f: string) => path.resolve(__dirname, "../../.cache", f);
const ready = ["swig.so", "cpmm_devnet.so", "cpmm_devnet_config.json"].every((f) => existsSync(C(f)));
const SOL = 1_000_000_000n;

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
const acct = (svm: LiteSVM, k: PublicKey) => {
  const a = svm.getAccount(address(k.toBase58()));
  return a.exists ? { exists: true as const, data: a.data } : { exists: false as const, data: new Uint8Array() };
};
const tokenBalance = (svm: LiteSVM, k: PublicKey) => { const a = acct(svm, k); return a.exists ? AccountLayout.decode(Buffer.from(a.data)).amount : 0n; };
const lam = (svm: LiteSVM, k: PublicKey) => svm.getBalance(address(k.toBase58())) ?? 0n;

function poolState(svm: LiteSVM, poolAddr: PublicKey): PoolState {
  const pool = decodePool(poolAddr, Uint8Array.from(acct(svm, poolAddr).data), "devnet");
  const cfg = acct(svm, pool.config);
  const vault = (k: PublicKey) => Buffer.from(acct(svm, k).data).readBigUInt64LE(64);
  const reserve0 = vault(pool.vault0) - pool.reservedFees0, reserve1 = vault(pool.vault1) - pool.reservedFees1;
  const solIs0 = pool.mint0.equals(NATIVE_MINT);
  return { pool, config: decodeConfig(pool.config, Uint8Array.from(cfg.data), "devnet"), reserve0, reserve1, reserveSol: solIs0 ? reserve0 : reserve1, reserveToken: solIs0 ? reserve1 : reserve0, solIs0 };
}

describe.skipIf(!ready)("copy-trading executor buys through a real CPMM pool for a Swig wallet (LiteSVM)", () => {
  it("buys within the role, delivers to the wallet, and stops at the cap", async () => {
    const svm = new LiteSVM();
    svm.addProgramFromFile(address(SWIG_PROGRAM_ID), C("swig.so"));
    svm.addProgramFromFile(address(CPMM.devnet.programId.toBase58()), C("cpmm_devnet.so"));
    for (const a of JSON.parse(readFileSync(C("cpmm_devnet_config.json"), "utf8")) as { address: string; owner: string; lamports: number; data: string }[]) {
      const data = Buffer.from(a.data, "base64");
      svm.setAccount({ address: address(a.address), programAddress: address(a.owner), lamports: lamports(BigInt(a.lamports)), data: Uint8Array.from(data), executable: false, space: BigInt(data.length) } as never);
    }
    const mintData = Buffer.alloc(MINT_SIZE);
    MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: NATIVE_MINT, supply: 0n, decimals: 9, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: NATIVE_MINT }, mintData);
    svm.setAccount({ address: address(NATIVE_MINT.toBase58()), programAddress: address(TOKEN_PROGRAM_ID.toBase58()), lamports: lamports(SOL), data: Uint8Array.from(mintData), executable: false, space: BigInt(MINT_SIZE) } as never);
    const clock = svm.getClock(); clock.unixTimestamp = 1_800_000_000n; svm.setClock(clock);

    const creator = Keypair.generate(), owner = Keypair.generate(), executor = Keypair.generate();
    for (const k of [creator, owner, executor]) svm.airdrop(address(k.publicKey.toBase58()), lamports(50n * SOL));

    // A token with no mint or freeze authority left, and a SOL pool for it.
    const mint = Keypair.generate();
    const creatorAta = getAssociatedTokenAddressSync(mint.publicKey, creator.publicKey);
    must(send(svm, [
      SystemProgram.createAccount({ fromPubkey: creator.publicKey, newAccountPubkey: mint.publicKey, lamports: Number(svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE))), space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
      createInitializeMint2Instruction(mint.publicKey, 6, creator.publicKey, null),
      createAssociatedTokenAccountIdempotentInstruction(creator.publicKey, creatorAta, creator.publicKey, mint.publicKey),
      createMintToInstruction(mint.publicKey, creatorAta, creator.publicKey, 1_000_000_000_000n),
    ], creator, mint));
    const cfgAddr = cpmmConfigAddress(0, "devnet");
    const config = decodeConfig(cfgAddr, Uint8Array.from(acct(svm, cfgAddr).data), "devnet");
    const { ixs: poolIxs, pool } = buildCreatePoolIxs({ owner: creator.publicKey, config, tokenMint: mint.publicKey, tokenProgram: TOKEN_PROGRAM_ID, solAmount: 10n * SOL, tokenAmount: 500_000_000_000n });
    must(send(svm, poolIxs, creator));
    svm.warpToSlot(svm.getClock().slot + 10n);
    const clock2 = svm.getClock(); clock2.unixTimestamp += 60n; svm.setClock(clock2);

    // The user's Swig wallet, funded, with the devnet executor role (0.3 SOL per window).
    const id = await automationSwigId(owner.publicKey);
    expect(await automationSwigId(owner.publicKey)).toEqual(id); // deterministic per owner
    const { swigAddress, ixs } = await buildCreateWallet(owner.publicKey, id);
    must(send(svm, ixs, owner));
    const load = () => Swig.fromRawAccountData(swigAddress, Uint8Array.from(acct(svm, swigAddress).data));
    must(send(svm, await buildDeposit(load(), owner.publicKey, 2n * SOL), owner));
    must(send(svm, await buildGrantExecutor(load(), owner.publicKey, executor.publicKey, { dailyCapLamports: (3n * SOL) / 10n, windowSlots: 1_000n }, "devnet"), owner));
    const swig = load();
    expect(checkAutomationRoles(swig, owner.publicKey, executor.publicKey, "devnet")).toMatchObject({ ok: true });
    expect(checkAutomationRoles(swig, owner.publicKey, executor.publicKey, "mainnet")).toEqual({ ok: false, reason: "programsOpen" });
    const wallet = await walletAddress(swig);
    const out = getAssociatedTokenAddressSync(mint.publicKey, wallet, true);

    // What the executor does for one copied buy (src/lib/swig/executor.ts, devnet route).
    const buyOnce = async (amount: bigint) => {
      const state = poolState(svm, pool);
      const q = quoteExactIn(state, "buy", amount, 100)!;
      const inner = stripForSwig(buildSwapIxs({ owner: wallet, state, side: "buy", amountIn: q.amountIn, minOut: q.minOut }), wallet);
      const swap = inner.find((ix) => ix.programId.equals(CPMM.devnet.programId))!;
      expect(checkBuyInstructions(inner, swap, wallet, mint.publicKey, executorPrograms("devnet")[0])).toBeNull();
      const before = { sol: lam(svm, wallet), out: tokenBalance(svm, out) };
      const r = send(svm, await buildExecutorSign(swig, executor.publicKey, inner), executor);
      return { r, q, before };
    };

    const first = await buyOnce(SOL / 10n);
    must(first.r);
    expect(tokenBalance(svm, out) - first.before.out).toBeGreaterThanOrEqual(first.q.minOut);
    expect(checkSimulatedBuy({ solBefore: first.before.sol, solAfter: lam(svm, wallet), outBefore: first.before.out, outAfter: tokenBalance(svm, out), lamports: SOL / 10n, minOut: first.q.minOut })).toBeNull();
    expect(lam(svm, executor.publicKey)).toBeLessThan(50n * SOL); // the executor paid the network fee

    const second = await buyOnce(SOL / 10n);
    must(second.r);
    expect(tokenBalance(svm, out)).toBeGreaterThan(second.before.out);
    const held = tokenBalance(svm, out);
    const over = await buyOnce(SOL / 10n); // 0.3 SOL plus the rent of the new token accounts is past the cap
    expect(over.r.ok, "third buy must exceed the 0.3 SOL window").toBe(false);
    expect(over.r.logs.join("\n")).toMatch(/swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB failed: insufficient funds/);
    expect(tokenBalance(svm, out)).toBe(held);

    // The owner takes the bought tokens to their own wallet (to sell there); the executor still cannot.
    must(send(svm, await buildWithdrawToken(swig, owner.publicKey, mint.publicKey, held), owner));
    expect(tokenBalance(svm, getAssociatedTokenAddressSync(mint.publicKey, owner.publicKey))).toBe(held);
    expect(tokenBalance(svm, out)).toBe(0n);
  });
});
