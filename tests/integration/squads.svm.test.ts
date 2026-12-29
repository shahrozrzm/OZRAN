/**
 * Runs the vault (Squads v4) flow against the real Squads program in LiteSVM:
 * create a 2-of-3 multisig, fund the vault, propose a SOL transfer, vote, execute.
 * Program binary and ProgramConfig are fetched from mainnet into .cache/ (skipped if absent).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LiteSVM } from "litesvm";
import { address, getTransactionDecoder, lamports } from "@solana/kit";
import { Keypair, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import * as sq from "@sqds/multisig";
import { buildCreateMultisig, buildTransferProposal, buildVote, decodeMultisig, decodeProgramConfig, decodeProposal, decodeProposalAction, proposalPda, transactionPda, SQUADS_PROGRAM_ID } from "@/lib/solana/squads";

const SO = path.resolve(import.meta.dirname, "../../.cache/squads_v4.so");
const CFG = path.resolve(import.meta.dirname, "../../.cache/squads_program_config.json");
const ready = existsSync(SO) && existsSync(CFG);

function svmWithSquads() {
  const svm = new LiteSVM();
  svm.addProgramFromFile(address(SQUADS_PROGRAM_ID.toBase58()), SO);
  const cfg = JSON.parse(readFileSync(CFG, "utf8"));
  svm.setAccount({ address: address(cfg.address), programAddress: address(cfg.owner), lamports: lamports(BigInt(cfg.lamports)), data: Buffer.from(cfg.data, "base64"), executable: false, space: BigInt(Buffer.from(cfg.data, "base64").length) } as never);
  return { svm, cfg };
}

function send(svm: LiteSVM, ixs: TransactionInstruction[], payer: Keypair, ...extra: Keypair[]) {
  const tx = new Transaction().add(...ixs);
  tx.recentBlockhash = svm.latestBlockhash();
  tx.feePayer = payer.publicKey;
  tx.sign(payer, ...extra);
  const res = svm.sendTransaction(getTransactionDecoder().decode(tx.serialize()));
  const err = "err" in res && typeof res.err === "function" ? res.err() : null;
  if (err !== null && err !== undefined) throw new Error(`tx failed: ${String(err)}\n${("meta" in res ? res.meta().logs() : []).join("\n")}`);
  svm.expireBlockhash();
}
const data = (svm: LiteSVM, k: PublicKey) => { const a = svm.getAccount(address(k.toBase58())); if (!a.exists) throw new Error("missing " + k.toBase58()); return Buffer.from(a.data); };
const bal = (svm: LiteSVM, k: PublicKey) => svm.getBalance(address(k.toBase58())) ?? 0n;

describe.skipIf(!ready)("Squads v4 vault flow in LiteSVM", () => {
  it("creates a 2-of-3 multisig, proposes, approves and executes a SOL transfer", async () => {
    const { svm, cfg } = svmWithSquads();
    const [a, b, c] = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
    for (const k of [a, b, c]) svm.airdrop(address(k.publicKey.toBase58()), lamports(5_000_000_000n));
    const { treasury } = decodeProgramConfig(Buffer.from(cfg.data, "base64"));
    const createKey = Keypair.generate();

    const created = buildCreateMultisig({ creator: a.publicKey, createKey: createKey.publicKey, members: [a.publicKey, b.publicKey, c.publicKey], threshold: 2, treasury, network: "mainnet" });
    expect(created.instructions).toHaveLength(3); // with the priority fee of Mainnet (BUG-121)
    send(svm, created.instructions, a, createKey);
    const ms = decodeMultisig(data(svm, created.multisigPda));
    expect(ms.threshold).toBe(2);
    expect(ms.members.map((m) => m.key).sort()).toEqual([a, b, c].map((k) => k.publicKey.toBase58()).sort());
    expect(ms.transactionIndex).toBe(0n);

    // Fund the vault, then propose 1 SOL to a recipient (proposer approves in the same tx).
    svm.airdrop(address(created.vaultPda.toBase58()), lamports(2_000_000_000n));
    const recipient = Keypair.generate().publicKey;
    send(svm, buildTransferProposal({ multisigPda: created.multisigPda, member: a.publicKey, transactionIndex: 1n, transfer: { kind: "sol", recipient, amount: 1_000_000_000n }, approve: true }), a);
    // The account written by the real program says what will happen, and who proposed it (BUG-080).
    expect(decodeProposalAction(data(svm, transactionPda(created.multisigPda, 1n)), created.multisigPda)).toEqual({ action: { kind: "sol", to: recipient.toBase58(), amount: "1000000000" }, creator: a.publicKey.toBase58(), index: "1" });
    let prop = decodeProposal(data(svm, proposalPda(created.multisigPda, 1n)));
    expect(prop.status).toBe("Active");
    expect(prop.approved).toEqual([a.publicKey.toBase58()]);

    // A non-member cannot vote.
    const outsider = Keypair.generate();
    svm.airdrop(address(outsider.publicKey.toBase58()), lamports(1_000_000_000n));
    expect(() => send(svm, buildVote({ multisigPda: created.multisigPda, member: outsider.publicKey, transactionIndex: 1n, decision: "approve" }), outsider)).toThrow();

    send(svm, buildVote({ multisigPda: created.multisigPda, member: b.publicKey, transactionIndex: 1n, decision: "approve" }), b);
    prop = decodeProposal(data(svm, proposalPda(created.multisigPda, 1n)));
    expect(prop.status).toBe("Approved");

    // Execute: the SDK reads the VaultTransaction account through a Connection; serve it from the SVM.
    const conn = { getAccountInfo: async (k: PublicKey) => { const a2 = svm.getAccount(address(k.toBase58())); return a2.exists ? { data: Buffer.from(a2.data), owner: new PublicKey(a2.programAddress), lamports: Number(a2.lamports), executable: false } : null; } };
    const { instruction } = await sq.instructions.vaultTransactionExecute({ connection: conn as never, multisigPda: created.multisigPda, transactionIndex: 1n, member: c.publicKey });
    send(svm, [instruction], c);
    expect(bal(svm, recipient)).toBe(1_000_000_000n);
    expect(decodeProposal(data(svm, proposalPda(created.multisigPda, 1n))).status).toBe("Executed");
  });

  it("rejects invalid configurations before building", () => {
    const k = Keypair.generate().publicKey;
    expect(() => buildCreateMultisig({ creator: k, createKey: k, members: [k], threshold: 2, treasury: k })).toThrow();
    expect(() => buildCreateMultisig({ creator: k, createKey: k, members: [k, k], threshold: 1, treasury: k })).toThrow();
  });
});
