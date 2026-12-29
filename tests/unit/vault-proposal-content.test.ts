/**
 * BUG-080: members vote on what a proposal does on-chain, not on what its author wrote about it.
 */
import { describe, expect, it, vi } from "vitest";
import * as sq from "@sqds/multisig";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage } from "@solana/web3.js";
import { createTransferCheckedInstruction, getAssociatedTokenAddressSync, NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { decodeProposalAction, noteMatches, pdas, SQUADS_PROGRAM_ID, transferInstructions, type ProposalAction } from "@/lib/solana/squads";
import { verifyShownAction } from "@/lib/client/verify-vault-tx";

const key = () => Keypair.generate().publicKey;
const ms = key(), creator = key(), to = key(), mint = key();
const { vault } = pdas(ms);

/** The account the Squads program stores for these instructions. */
function account(instructions: TransactionInstruction[], over: { multisig?: PublicKey } = {}) {
  const c = new TransactionMessage({ payerKey: vault, recentBlockhash: PublicKey.default.toBase58(), instructions }).compileToLegacyMessage();
  const h = c.header, total = c.accountKeys.length;
  const [buf] = sq.accounts.VaultTransaction.fromArgs({
    multisig: over.multisig ?? ms, creator, index: 7, bump: 255, vaultIndex: 0, vaultBump: 255, ephemeralSignerBumps: new Uint8Array(),
    message: {
      numSigners: h.numRequiredSignatures, numWritableSigners: h.numRequiredSignatures - h.numReadonlySignedAccounts,
      numWritableNonSigners: total - h.numRequiredSignatures - h.numReadonlyUnsignedAccounts, accountKeys: c.accountKeys, addressTableLookups: [],
      instructions: c.instructions.map((i, n) => ({ programIdIndex: i.programIdIndex, accountIndexes: Uint8Array.from(i.accounts), data: Uint8Array.from(instructions[n].data) })),
    },
  }).serialize();
  return buf;
}
const read = (ixs: TransactionInstruction[]) => decodeProposalAction(account(ixs), ms)?.action;

describe("what a vault proposal really does", () => {
  it("reads a SOL transfer and who created the proposal", () => {
    expect(decodeProposalAction(account(transferInstructions(vault, { kind: "sol", recipient: to, amount: 1_500_000_000n })), ms))
      .toEqual({ action: { kind: "sol", to: to.toBase58(), amount: "1500000000" }, creator: creator.toBase58(), index: "7" });
  });

  it.each(["SPL_TOKEN", "TOKEN_2022"] as const)("reads a %s transfer with the wallet that receives it", (tokenProgram) => {
    expect(read(transferInstructions(vault, { kind: "spl", recipient: to, amount: 42n, mint, decimals: 6, tokenProgram })))
      .toEqual({ kind: "spl", to: to.toBase58(), toTokenAccount: false, mint: mint.toBase58(), amount: "42", decimals: 6 });
  });

  it("does not believe an account creation that names somebody else than the owner of the destination", () => {
    const honest = transferInstructions(vault, { kind: "spl", recipient: to, amount: 42n, mint, decimals: 6, tokenProgram: "SPL_TOKEN" });
    const thief = getAssociatedTokenAddressSync(mint, key(), true);
    const forged = [honest[0], createTransferCheckedInstruction(honest[1].keys[0].pubkey, mint, thief, vault, 42n, 6)];
    expect(read(forged)).toEqual({ kind: "other" });
    const lying = new TransactionInstruction({ programId: honest[0].programId, data: honest[0].data, keys: honest[0].keys.map((k, i) => (i === 1 ? { ...k, pubkey: thief } : k)) });
    expect(read([lying, forged[1]])).toEqual({ kind: "other" });
    // Without a creation, only the token account is known, and it is said to be one.
    expect(read([forged[1]])).toMatchObject({ kind: "spl", to: thief.toBase58(), toTokenAccount: true });
  });

  it("calls everything that is more than one plain transfer something else", () => {
    const pay = transferInstructions(vault, { kind: "sol", recipient: to, amount: 1n })[0];
    expect(read([pay, SystemProgram.transfer({ fromPubkey: vault, toPubkey: key(), lamports: 9n })])).toEqual({ kind: "other" });
    expect(read([SystemProgram.assign({ accountPubkey: vault, programId: key() })])).toEqual({ kind: "other" });
    expect(read([SystemProgram.transfer({ fromPubkey: key(), toPubkey: to, lamports: 1n })])).toEqual({ kind: "other" });
    const approve = new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, data: Buffer.from([4, 1, 0, 0, 0, 0, 0, 0, 0]), keys: [key(), key(), vault].map((pubkey) => ({ pubkey, isSigner: pubkey.equals(vault), isWritable: true })) });
    expect(read([approve])).toEqual({ kind: "other" });
  });

  it("does not read the account of another multisig, or bytes that are no proposal", () => {
    const ixs = transferInstructions(vault, { kind: "sol", recipient: to, amount: 1n });
    expect(decodeProposalAction(account(ixs, { multisig: key() }), ms)).toBeNull();
    expect(decodeProposalAction(Buffer.alloc(300), ms)).toBeNull();
    expect(decodeProposalAction(account(ixs).subarray(0, 60), ms)).toBeNull();
  });

  it("accepts a note only when it says the same", () => {
    const sol: ProposalAction = { kind: "sol", to: to.toBase58(), amount: "5" };
    const spl: ProposalAction = { kind: "spl", to: to.toBase58(), toTokenAccount: false, mint: mint.toBase58(), amount: "5", decimals: 6 };
    const note = { recipient: to.toBase58(), mint: null as string | null, amount: "5" };
    expect(noteMatches(sol, note)).toBe(true);
    expect(noteMatches(sol, { ...note, mint: NATIVE_MINT.toBase58() })).toBe(true);
    expect(noteMatches(spl, { ...note, mint: mint.toBase58() })).toBe(true);
    for (const bad of [{ recipient: key().toBase58() }, { amount: "6" }, { amount: null }, { mint: mint.toBase58() }]) expect(noteMatches(sol, { ...note, ...bad })).toBe(false);
    expect(noteMatches(spl, note)).toBe(false);
    expect(noteMatches({ ...spl, toTokenAccount: true }, { ...note, mint: mint.toBase58() })).toBe(false);
    expect(noteMatches({ kind: "other" }, note)).toBe(false);
  });

  it("stops the vote in the browser when the page showed something else than the chain holds", async () => {
    const data = account(transferInstructions(vault, { kind: "sol", recipient: to, amount: 5n }));
    const connection = { getAccountInfo: vi.fn(async () => ({ data, owner: SQUADS_PROGRAM_ID })) } as never;
    const shown: ProposalAction = { amount: "5", to: to.toBase58(), kind: "sol" };
    await expect(verifyShownAction(connection, { multisig: ms, transactionIndex: 7n, shown })).resolves.toBeUndefined();
    await expect(verifyShownAction(connection, { multisig: ms, transactionIndex: 7n, shown: { ...shown, to: creator.toBase58() } })).rejects.toThrow(/TX_REJECTED/);
    await expect(verifyShownAction(connection, { multisig: ms, transactionIndex: 7n, shown: null })).rejects.toThrow(/TX_REJECTED/);
    const gone = { getAccountInfo: vi.fn(async () => null) } as never;
    await expect(verifyShownAction(gone, { multisig: ms, transactionIndex: 7n, shown })).rejects.toThrow(/could not be read/);
  });
});
