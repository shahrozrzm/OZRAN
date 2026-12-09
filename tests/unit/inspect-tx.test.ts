import { describe, expect, it } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import {
  NATIVE_MINT, createApproveInstruction, createCloseAccountInstruction, createSetAuthorityInstruction,
  createSyncNativeInstruction, createTransferInstruction, getAssociatedTokenAddressSync, AuthorityType,
  createAssociatedTokenAccountIdempotentInstruction,
} from "@solana/spl-token";
import { BASE_PROGRAMS, PROGRAMS, checkDeltas, checkQuoteThreshold, inspectInstructions, solOverhead } from "@/lib/solana/inspect-tx";
import { verifyRebuilt } from "@/lib/client/verify-server-tx";
import { buildCreateMultisig, buildTransferProposal, buildVote } from "@/lib/solana/squads";

const wallet = Keypair.generate().publicKey;
const attacker = Keypair.generate().publicKey;
const treasury = Keypair.generate().publicKey;
const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, wallet);
const jup = new TransactionInstruction({ programId: new PublicKey(PROGRAMS.jupiterSwap), keys: [], data: Buffer.from([1, 2, 3]) });
const policy = { wallet: wallet.toBase58(), programs: [...BASE_PROGRAMS, PROGRAMS.jupiterSwap] };
const honest = [
  ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
  ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
  createAssociatedTokenAccountIdempotentInstruction(wallet, wsol, wallet, NATIVE_MINT),
  SystemProgram.transfer({ fromPubkey: wallet, toPubkey: wsol, lamports: 100_000_000 }),
  createSyncNativeInstruction(wsol),
  jup,
  createCloseAccountInstruction(wsol, wallet, wallet),
];
const reason = (r: ReturnType<typeof inspectInstructions>) => (r.ok ? "ok" : r.reason);

describe("inspectInstructions", () => {
  it("accepts a normal Jupiter swap shape and prices the priority fee", () => {
    const r = inspectInstructions(wallet, honest, policy);
    expect(r).toMatchObject({ ok: true, priorityLamports: 300n, newAccounts: 1 });
  });
  it("accepts exactly the disclosed fee, once", () => {
    const fee = { treasury: treasury.toBase58(), lamports: 300_000n };
    expect(reason(inspectInstructions(wallet, [...honest, SystemProgram.transfer({ fromPubkey: wallet, toPubkey: treasury, lamports: 300_000 })], { ...policy, fee }))).toBe("ok");
  });
  it.each([
    ["another fee payer", attacker, honest, /fee payer/],
    ["a hidden SOL transfer", wallet, [...honest, SystemProgram.transfer({ fromPubkey: wallet, toPubkey: attacker, lamports: 1 })], /Unexpected SOL transfer/],
    ["an undisclosed fee", wallet, [...honest, SystemProgram.transfer({ fromPubkey: wallet, toPubkey: treasury, lamports: 300_000 })], /Unexpected SOL transfer/],
    ["a token approval", wallet, [...honest, createApproveInstruction(wsol, attacker, wallet, 1n)], /not allowed/],
    ["a token transfer", wallet, [...honest, createTransferInstruction(wsol, attacker, wallet, 1n)], /not allowed/],
    ["handing over account ownership", wallet, [...honest, createSetAuthorityInstruction(wsol, wallet, AuthorityType.AccountOwner, attacker)], /not allowed/],
    ["closing into another wallet", wallet, [...honest, createCloseAccountInstruction(wsol, attacker, wallet)], /someone else/],
    ["assigning the wallet to a program", wallet, [...honest, SystemProgram.assign({ accountPubkey: wallet, programId: attacker })], /System instruction 1/],
    ["allocating data on the wallet", wallet, [...honest, SystemProgram.allocate({ accountPubkey: wallet, space: 100 })], /System instruction 8/],
    ["an account owned by another program", wallet, [...honest, SystemProgram.createAccount({ fromPubkey: wallet, newAccountPubkey: attacker, lamports: 1, space: 0, programId: attacker })], /unexpected program/],
    ["an unknown program", wallet, [...honest, new TransactionInstruction({ programId: attacker, keys: [], data: Buffer.alloc(0) })], /Unexpected program/],
    ["a huge priority fee", wallet, [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000_000 }), jup], /priority fee/],
  ])("rejects %s", (_l, payer, ixs, re) => {
    expect(reason(inspectInstructions(payer as PublicKey, ixs as TransactionInstruction[], policy))).toMatch(re as RegExp);
  });
  it("rejects a fee that differs from what was shown, or appears twice", () => {
    const fee = { treasury: treasury.toBase58(), lamports: 300_000n };
    const t = (l: number) => SystemProgram.transfer({ fromPubkey: wallet, toPubkey: treasury, lamports: l });
    expect(reason(inspectInstructions(wallet, [...honest, t(300_001)], { ...policy, fee }))).toMatch(/differs/);
    expect(reason(inspectInstructions(wallet, [...honest, t(300_000), t(300_000)], { ...policy, fee }))).toMatch(/twice/);
  });
});

describe("one trade instruction", () => {
  it("rejects a second hidden Jupiter route when only one is allowed", () => {
    const once = { ...policy, once: [PROGRAMS.jupiterSwap] };
    expect(reason(inspectInstructions(wallet, honest, once))).toBe("ok");
    expect(reason(inspectInstructions(wallet, [...honest, jup], once))).toMatch(/more than one trade/);
  });
});

describe("checkDeltas: other tokens", () => {
  const sol = NATIVE_MINT.toBase58();
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const bonk = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  it("rejects a transaction that lowers a token the user did not choose", () => {
    const expect_ = [{ kind: "spend" as const, mint: sol, max: 100n }, { kind: "receive" as const, mint: bonk, min: 10n }];
    expect(checkDeltas(new Map([[sol, -100n], [bonk, 10n]]), expect_, 0n)).toBeNull();
    expect(checkDeltas(new Map([[sol, -100n], [bonk, 10n], [usdc, -1n]]), expect_, 0n)).toMatchObject({ ok: false, reason: expect.stringMatching(/did not choose/) });
    expect(checkDeltas(new Map([[sol, -100n], [bonk, 10n], [usdc, 5n]]), expect_, 0n)).toBeNull();
  });
});

describe("checkDeltas", () => {
  const sol = NATIVE_MINT.toBase58(), usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const ok = inspectInstructions(wallet, honest, policy) as Extract<ReturnType<typeof inspectInstructions>, { ok: true }>;
  const over = solOverhead(ok, 1);
  it("passes when the trade does what was shown", () => {
    expect(checkDeltas(new Map([[sol, -100_000_000n - 5_300n], [usdc, 20_000_000n]]), [{ kind: "spend", mint: sol, max: 100_000_000n }, { kind: "receive", mint: usdc, min: 19_900_000n }], over)).toBeNull();
  });
  it("fails when the output does not arrive in the wallet", () => {
    expect(checkDeltas(new Map([[sol, -100_005_300n], [usdc, 0n]]), [{ kind: "spend", mint: sol, max: 100_000_000n }, { kind: "receive", mint: usdc, min: 19_900_000n }], over)).toMatchObject({ ok: false });
  });
  it("fails when more than the amount leaves the wallet", () => {
    expect(checkDeltas(new Map([[usdc, -30_000_000n]]), [{ kind: "spend", mint: usdc, max: 20_000_000n }], over)).toMatchObject({ ok: false });
  });
  it("fails when SOL leaves a token-only trade beyond its fees", () => {
    expect(checkDeltas(new Map([[usdc, -20_000_000n], [sol, -50_000_000n]]), [{ kind: "spend", mint: usdc, max: 20_000_000n }], over)).toMatchObject({ ok: false });
  });
});

describe("checkQuoteThreshold", () => {
  it("accepts the user's slippage and rejects a looser one", () => {
    expect(checkQuoteThreshold({ outAmount: "1000000", otherAmountThreshold: "995000", slippageBps: 50 }, 50)).toBeNull();
    expect(checkQuoteThreshold({ outAmount: "1000000", otherAmountThreshold: "900000", slippageBps: 50 }, 50)).toMatch(/slippage/);
    expect(checkQuoteThreshold({ outAmount: "1000000", otherAmountThreshold: "990000", slippageBps: 100 }, 50)).toMatch(/slippage/);
    expect(checkQuoteThreshold({ outAmount: "1000000", otherAmountThreshold: "1000000", slippageBps: 50, swapMode: "ExactOut" }, 50)).toMatch(/exact-input/);
  });
});

describe("verifyRebuilt (vault transactions)", () => {
  const serialize = (ixs: TransactionInstruction[], payer = wallet) => new Transaction({ feePayer: payer, blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1 }).add(...ixs).serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
  const ms = Keypair.generate().publicKey;
  const createKey = Keypair.generate().publicKey;
  const member2 = Keypair.generate().publicKey;
  it("accepts the exact multisig the user asked for and rejects a changed member or threshold", () => {
    const want = buildCreateMultisig({ creator: wallet, createKey, members: [wallet, member2], threshold: 2, treasury }).instructions;
    expect(() => verifyRebuilt(serialize(want), wallet, want)).not.toThrow();
    const swapped = buildCreateMultisig({ creator: wallet, createKey, members: [wallet, attacker], threshold: 2, treasury }).instructions;
    expect(() => verifyRebuilt(serialize(swapped), wallet, want)).toThrow(/does not match/);
    const lower = buildCreateMultisig({ creator: wallet, createKey, members: [wallet, member2], threshold: 1, treasury }).instructions;
    expect(() => verifyRebuilt(serialize(lower), wallet, want)).toThrow(/does not match/);
  });
  it("rejects a proposal paying someone else or a different amount, and a vote on another proposal", () => {
    const p = (recipient: PublicKey, amount: bigint) => buildTransferProposal({ multisigPda: ms, member: wallet, transactionIndex: 3n, transfer: { kind: "sol", recipient, amount }, approve: true });
    expect(() => verifyRebuilt(serialize(p(member2, 5n)), wallet, [p(member2, 5n)])).not.toThrow();
    expect(() => verifyRebuilt(serialize(p(attacker, 5n)), wallet, [p(member2, 5n)])).toThrow(/does not match/);
    expect(() => verifyRebuilt(serialize(p(member2, 6n)), wallet, [p(member2, 5n)])).toThrow(/does not match/);
    const vote = (i: bigint) => buildVote({ multisigPda: ms, member: wallet, transactionIndex: i, decision: "approve" });
    expect(() => verifyRebuilt(serialize(vote(4n)), wallet, vote(3n))).toThrow(/does not match/);
    expect(() => verifyRebuilt(serialize([...vote(3n), SystemProgram.transfer({ fromPubkey: wallet, toPubkey: attacker, lamports: 1 })]), wallet, vote(3n))).toThrow(/does not match/);
    expect(() => verifyRebuilt(serialize(vote(3n), attacker), wallet, vote(3n))).toThrow(/fee payer/);
  });
});
