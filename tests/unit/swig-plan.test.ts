import bs58 from "bs58";
/** Pure rules of the automated copy-trading executor (src/lib/swig/plan.ts) and its server switches (config.ts). */
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { buildSwapIxs, CPMM, type PoolState } from "@/lib/solana/cpmm";
import { AUTOMATION_DAYS, checkBuyInstructions, checkSimulatedBuy, DEFAULT_AUTOMATION_DAYS, expiryFrom, MAX_SIGNAL_AGE_SEC, MIN_BUY_LAMPORTS, planBuy, stripForSwig } from "@/lib/swig/plan";
import { automationNetworks, executorKeypair, MAINNET_AUTOMATION_ALLOWED } from "@/lib/swig/config";
import { executorPrograms, validatePolicy } from "@/lib/swig/automation";

const SOL = 1_000_000_000n;
const now = 1_800_000_000;
const follow = { sizing: "fixed", fixedLamports: SOL / 10n, ratioBps: 1000, maxLamports: SOL };
const automation = { maxTradeLamports: SOL / 20n, dailyCapLamports: SOL / 2n, enabledAtSec: now - 3600 };
const buy = { side: "buy" as const, blockTime: now - 30, mint: Keypair.generate().publicKey.toBase58(), solLamports: (2n * SOL).toString() };

describe("planBuy", () => {
  it("sizes by the follow, then the per-trade size, then what is left of the cap", () => {
    expect(planBuy({ signal: buy, follow, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ lamports: SOL / 20n });
    expect(planBuy({ signal: buy, follow: { ...follow, fixedLamports: SOL / 100n }, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ lamports: SOL / 100n });
    expect(planBuy({ signal: buy, follow, automation, spentInWindowLamports: SOL / 2n - SOL / 50n, nowSec: now })).toEqual({ lamports: SOL / 50n });
  });
  it("skips sells, stale and pre-start signals, used-up caps and dust", () => {
    expect(planBuy({ signal: { ...buy, side: "sell" }, follow, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ skip: "side" });
    expect(planBuy({ signal: { ...buy, blockTime: now - MAX_SIGNAL_AGE_SEC - 1 }, follow, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ skip: "stale" });
    expect(planBuy({ signal: { ...buy, blockTime: now - 7200 }, follow, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ skip: "beforeStart" });
    expect(planBuy({ signal: { ...buy, blockTime: null }, follow, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ skip: "beforeStart" });
    expect(planBuy({ signal: buy, follow, automation, spentInWindowLamports: SOL / 2n, nowSec: now })).toEqual({ skip: "cap" });
    expect(planBuy({ signal: buy, follow: { ...follow, fixedLamports: MIN_BUY_LAMPORTS - 1n }, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ skip: "tooSmall" });
    expect(planBuy({ signal: { ...buy, mint: NATIVE_MINT.toBase58() }, follow, automation, spentInWindowLamports: 0n, nowSec: now })).toEqual({ skip: "sameMint" });
  });
});

describe("checkBuyInstructions on a devnet CPMM buy for a Swig wallet", () => {
  const wallet = PublicKey.findProgramAddressSync([Buffer.from("swig-wallet")], new PublicKey("swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB"))[0];
  const mint = Keypair.generate().publicKey;
  const [mint0, mint1] = NATIVE_MINT.toBuffer().compare(mint.toBuffer()) < 0 ? [NATIVE_MINT, mint] : [mint, NATIVE_MINT];
  const k = () => Keypair.generate().publicKey;
  const state = {
    pool: { network: "devnet", address: k(), config: k(), mint0, mint1, vault0: k(), vault1: k(), program0: TOKEN_PROGRAM_ID, program1: TOKEN_PROGRAM_ID, observation: k() },
    solIs0: mint0.equals(NATIVE_MINT),
  } as unknown as PoolState;
  const prog = executorPrograms("devnet")[0];
  const build = () => {
    const all = buildSwapIxs({ owner: wallet, state, side: "buy", amountIn: SOL / 20n, minOut: 1n });
    const inner = stripForSwig(all, wallet);
    return { all, inner, swap: inner.find((i) => i.programId.equals(CPMM.devnet.programId))! };
  };

  it("accepts the app's own buy, with compute budget and the WSOL close stripped", () => {
    const { all, inner, swap } = build();
    expect(all.length - inner.length).toBe(2);
    expect(checkBuyInstructions(inner, swap, wallet, mint, prog)).toBeNull();
  });
  it("refuses a SOL transfer to anyone but the wallet's WSOL account", () => {
    const { inner, swap } = build();
    expect(checkBuyInstructions([...inner, SystemProgram.transfer({ fromPubkey: wallet, toPubkey: k(), lamports: 1 })], swap, wallet, mint, prog)).toMatch(/outside the wallet/);
  });
  it("refuses token accounts for someone else, token transfers, other programs and other signers", () => {
    const { inner, swap } = build();
    const other = k();
    expect(checkBuyInstructions([createAssociatedTokenAccountIdempotentInstruction(wallet, getAssociatedTokenAddressSync(mint, other), other, mint), ...inner], swap, wallet, mint, prog)).toMatch(/someone else/);
    const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, wallet, true);
    expect(checkBuyInstructions([...inner, createTransferInstruction(wsol, k(), wallet, 1n)], swap, wallet, mint, prog)).toMatch(/unexpected token instruction/);
    expect(checkBuyInstructions([...inner, new TransactionInstruction({ programId: k(), keys: [], data: Buffer.alloc(0) })], swap, wallet, mint, prog)).toMatch(/not allowed/);
    const signer = new TransactionInstruction({ programId: swap.programId, keys: [...swap.keys, { pubkey: other, isSigner: true, isWritable: false }], data: swap.data });
    expect(checkBuyInstructions(inner.map((i) => (i === swap ? signer : i)), signer, wallet, mint, prog)).toMatch(/unexpected signer/);
    expect(checkBuyInstructions([...inner, swap], swap, wallet, mint, prog)).toMatch(/more than one swap/);
    expect(checkBuyInstructions(inner, swap, wallet, mint, executorPrograms("mainnet")[0])).toMatch(/not the network's swap program/);
  });
  it("refuses a swap that delivers to an account other than the wallet's own", () => {
    const { inner, swap } = build();
    expect(checkBuyInstructions(inner, swap, wallet, Keypair.generate().publicKey, prog)).toMatch(/does not deliver/);
  });
});

describe("checkSimulatedBuy", () => {
  const base = { solBefore: 2n * SOL, solAfter: 2n * SOL - SOL / 20n - 4_000_000n, outBefore: 0n, outAfter: 1_000n, lamports: SOL / 20n, minOut: 900n };
  it("accepts a buy that delivers at least the minimum and spends the planned SOL plus rent", () => expect(checkSimulatedBuy(base)).toBeNull());
  it("refuses less than the minimum, nothing received, or more SOL spent", () => {
    expect(checkSimulatedBuy({ ...base, outAfter: 899n })).toMatch(/not receive/);
    expect(checkSimulatedBuy({ ...base, outAfter: 0n, minOut: 0n })).toMatch(/not receive/);
    expect(checkSimulatedBuy({ ...base, solAfter: base.solAfter - 2_000_000n })).toMatch(/more SOL/);
  });
});

describe("automation switches", () => {
  it("are off by default, and mainnet is refused in code", () => {
    expect(automationNetworks({})).toEqual([]);
    expect(automationNetworks({ COPY_AUTOMATION_NETWORKS: "devnet" })).toEqual(["devnet"]);
    expect(MAINNET_AUTOMATION_ALLOWED).toBe(false);
    expect(automationNetworks({ COPY_AUTOMATION_NETWORKS: "devnet,mainnet" })).toEqual(["devnet"]);
  });
  it("reads only a well-formed executor key", () => {
    expect(executorKeypair({})).toBeNull();
    expect(executorKeypair({ SWIG_EXECUTOR_KEY: "not json" })).toBeNull();
    expect(executorKeypair({ SWIG_EXECUTOR_KEY: JSON.stringify([1, 2, 3]) })).toBeNull();
    const kp = Keypair.generate();
    expect(executorKeypair({ SWIG_EXECUTOR_KEY: JSON.stringify(Array.from(kp.secretKey)) })?.publicKey.equals(kp.publicKey)).toBe(true);
    // The base58 form wallets export, also with the spaces, newline or quotes a paste can bring.
    const b58 = bs58.encode(kp.secretKey);
    for (const v of [b58, ` ${b58}\n`, `"${b58}"`, `\n${JSON.stringify(Array.from(kp.secretKey))} `]) expect(executorKeypair({ SWIG_EXECUTOR_KEY: v })?.publicKey.equals(kp.publicKey)).toBe(true);
    // 64 bytes whose second half is not the first half's public key are refused.
    const bad = Uint8Array.from(kp.secretKey); bad[40] ^= 1;
    expect(executorKeypair({ SWIG_EXECUTOR_KEY: bs58.encode(bad) })).toBeNull();
    expect(executorKeypair({ SWIG_EXECUTOR_KEY: bs58.encode(kp.secretKey.slice(0, 32)) })).toBeNull();
  });
  it("expiry: 1, 7 or 30 days, 7 by default", () => {
    expect(AUTOMATION_DAYS).toEqual([1, 7, 30]);
    expect(DEFAULT_AUTOMATION_DAYS).toBe(7);
    expect(expiryFrom(0, 7).getTime()).toBe(7 * 86_400_000);
  });
  it("policy ceilings", () => expect(validatePolicy({ dailyCapLamports: 5n * SOL + 1n })).toBe("capTooHigh"));
});
