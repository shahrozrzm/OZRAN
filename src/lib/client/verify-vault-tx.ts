/**
 * Squads vault transactions are built by the server from inputs the browser already has, so the browser rebuilds
 * the same instructions with the same pure builders and requires an exact match before the wallet signs. Anything
 * the server might change (members, threshold, recipient, amount, which proposal is voted on) would break the match.
 */
import * as multisig from "@sqds/multisig";
import { PublicKey, Transaction, type Connection } from "@solana/web3.js";
import { NATIVE_MINT, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { SQUADS_PROGRAM_ID, buildCreateMultisig, buildTransferProposal, buildVote, decodeProgramConfig, programConfigPda, proposalPda, transactionPda, type TransferSpec } from "@/lib/solana/squads";
import { TxRejected, verifyRebuilt } from "./verify-server-tx";

export async function verifyVaultCreate(connection: Connection, b64: string, a: { creator: PublicKey; createKey: PublicKey; members: PublicKey[]; threshold: number }) {
  const cfg = await connection.getAccountInfo(programConfigPda());
  if (!cfg) throw new TxRejected("Squads program config not found on this network");
  const { treasury } = decodeProgramConfig(Buffer.from(cfg.data));
  const members = [...new Set([a.creator.toBase58(), ...a.members.map((m) => m.toBase58())])].map((m) => new PublicKey(m));
  verifyRebuilt(b64, a.creator, buildCreateMultisig({ creator: a.creator, createKey: a.createKey, members, threshold: a.threshold, treasury }).instructions);
}

export async function verifyVaultProposal(connection: Connection, b64: string, a: { multisig: PublicKey; member: PublicKey; transactionIndex: bigint; recipient: PublicKey; amount: bigint; mint?: string; memo?: string }) {
  let transfer: TransferSpec;
  if (!a.mint || a.mint === NATIVE_MINT.toBase58()) transfer = { kind: "sol", recipient: a.recipient, amount: a.amount };
  else {
    const acc = await connection.getParsedAccountInfo(new PublicKey(a.mint));
    const parsed = acc.value && "parsed" in acc.value.data ? acc.value.data.parsed as { type?: string; info?: { decimals: number } } : null;
    if (parsed?.type !== "mint" || parsed.info == null) throw new TxRejected("Unknown token mint");
    transfer = { kind: "spl", recipient: a.recipient, amount: a.amount, mint: new PublicKey(a.mint), decimals: parsed.info.decimals, tokenProgram: acc.value!.owner.equals(TOKEN_2022_PROGRAM_ID) ? "TOKEN_2022" : "SPL_TOKEN" };
  }
  const base = { multisigPda: a.multisig, member: a.member, transactionIndex: a.transactionIndex, transfer, memo: a.memo };
  // The server adds the proposer's approval only when the member may vote, so both shapes are acceptable.
  verifyRebuilt(b64, a.member, [buildTransferProposal({ ...base, approve: true }), buildTransferProposal({ ...base, approve: false })]);
}

export function verifyVaultVote(b64: string, a: { multisig: PublicKey; member: PublicKey; transactionIndex: bigint; decision: "approve" | "reject" }) {
  verifyRebuilt(b64, a.member, buildVote({ multisigPda: a.multisig, member: a.member, transactionIndex: a.transactionIndex, decision: a.decision }));
}

const EXECUTE = Buffer.from(multisig.generated.vaultTransactionExecuteInstructionDiscriminator);

/** Execute runs only what the members already approved on-chain; check it is exactly that instruction for that proposal. */
export function verifyVaultExecute(b64: string, a: { multisig: PublicKey; member: PublicKey; transactionIndex: bigint }) {
  const tx = Transaction.from(Buffer.from(b64, "base64"));
  if (!tx.feePayer?.equals(a.member)) throw new TxRejected("The fee payer is not your wallet");
  if (tx.instructions.length !== 1) throw new TxRejected("Unexpected extra instructions");
  const [ix] = tx.instructions;
  if (!ix.programId.equals(SQUADS_PROGRAM_ID) || Buffer.compare(Buffer.from(ix.data.subarray(0, 8)), EXECUTE) !== 0) throw new TxRejected("Not a Squads execute instruction");
  const keys = ix.keys.map((k) => k.pubkey.toBase58());
  const want = [a.multisig, proposalPda(a.multisig, a.transactionIndex), transactionPda(a.multisig, a.transactionIndex), a.member].map((k) => k.toBase58());
  if (keys.slice(0, 4).join() !== want.join()) throw new TxRejected("The execute instruction targets a different proposal");
}
