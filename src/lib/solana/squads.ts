import * as multisig from "@sqds/multisig";
import { PublicKey, SystemProgram, TransactionInstruction, TransactionMessage } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

/**
 * Squads v4 instruction builders. Pure (no network) so they are unit/integration tested in LiteSVM
 * against the real Squads program. The server returns these as UNSIGNED transactions; the member's
 * wallet is the only signer (plus an ephemeral create key for new multisigs, signed in the browser).
 */
export const SQUADS_PROGRAM_ID = multisig.PROGRAM_ID;
const { Permissions } = multisig.types;

export function pdas(multisigPda: PublicKey, vaultIndex = 0) {
  return { vault: multisig.getVaultPda({ multisigPda, index: vaultIndex })[0] };
}

export function buildCreateMultisig(p: { creator: PublicKey; createKey: PublicKey; members: PublicKey[]; threshold: number; treasury: PublicKey; timeLock?: number }) {
  if (p.threshold < 1 || p.threshold > p.members.length) throw new Error("Threshold must be between 1 and the number of members");
  const unique = new Set(p.members.map((m) => m.toBase58()));
  if (unique.size !== p.members.length) throw new Error("Duplicate member");
  const [multisigPda] = multisig.getMultisigPda({ createKey: p.createKey });
  const ix = multisig.instructions.multisigCreateV2({
    treasury: p.treasury,
    creator: p.creator,
    multisigPda,
    configAuthority: null, // autonomous: config changes require a member vote
    threshold: p.threshold,
    members: p.members.map((key) => ({ key, permissions: Permissions.all() })),
    timeLock: p.timeLock ?? 0,
    createKey: p.createKey,
    rentCollector: null,
  });
  return { instructions: [ix], multisigPda, vaultPda: pdas(multisigPda).vault };
}

/**
 * Why an existing account cannot be the recipient of a transfer. Funds sent to a program, a token's mint, a token account
 * or a multisig account (instead of its vault) cannot be moved again (BUG-058). An address without an account is a new wallet.
 */
export function badRecipient(acc: { owner: string; executable: boolean } | null): boolean {
  return !!acc && (acc.executable || [TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58(), SQUADS_PROGRAM_ID.toBase58()].includes(acc.owner));
}

export type TransferSpec = { recipient: PublicKey; amount: bigint } & ({ kind: "sol" } | { kind: "spl"; mint: PublicKey; decimals: number; tokenProgram: "SPL_TOKEN" | "TOKEN_2022" });

export function transferInstructions(vault: PublicKey, t: TransferSpec): TransactionInstruction[] {
  if (t.amount <= 0n) throw new Error("Amount must be positive");
  if (t.kind === "sol") return [SystemProgram.transfer({ fromPubkey: vault, toPubkey: t.recipient, lamports: t.amount })];
  const programId = t.tokenProgram === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const from = getAssociatedTokenAddressSync(t.mint, vault, true, programId);
  const to = getAssociatedTokenAddressSync(t.mint, t.recipient, true, programId);
  return [
    createAssociatedTokenAccountIdempotentInstruction(vault, to, t.recipient, t.mint, programId),
    createTransferCheckedInstruction(from, t.mint, to, vault, t.amount, t.decimals, [], programId),
  ];
}

/** Create a vault transaction + proposal; optionally cast the proposer's own approval in the same transaction. */
export function buildTransferProposal(p: { multisigPda: PublicKey; member: PublicKey; transactionIndex: bigint; transfer: TransferSpec; approve: boolean; memo?: string; vaultIndex?: number }) {
  const vaultIndex = p.vaultIndex ?? 0;
  const { vault } = pdas(p.multisigPda, vaultIndex);
  const message = new TransactionMessage({ payerKey: vault, recentBlockhash: PublicKey.default.toBase58(), instructions: transferInstructions(vault, p.transfer) });
  const ixs = [
    multisig.instructions.vaultTransactionCreate({ multisigPda: p.multisigPda, transactionIndex: p.transactionIndex, creator: p.member, vaultIndex, ephemeralSigners: 0, transactionMessage: message, memo: p.memo }),
    multisig.instructions.proposalCreate({ multisigPda: p.multisigPda, creator: p.member, transactionIndex: p.transactionIndex }),
  ];
  if (p.approve) ixs.push(multisig.instructions.proposalApprove({ multisigPda: p.multisigPda, transactionIndex: p.transactionIndex, member: p.member }));
  return ixs;
}

export function buildVote(p: { multisigPda: PublicKey; member: PublicKey; transactionIndex: bigint; decision: "approve" | "reject" }) {
  const f = p.decision === "approve" ? multisig.instructions.proposalApprove : multisig.instructions.proposalReject;
  return [f({ multisigPda: p.multisigPda, transactionIndex: p.transactionIndex, member: p.member })];
}

export type ProposalView = {
  index: string;
  status: string;
  approved: string[];
  rejected: string[];
  cancelled: string[];
};

export function decodeMultisig(data: Buffer) {
  const [m] = multisig.accounts.Multisig.deserialize(data);
  return {
    threshold: m.threshold,
    timeLock: m.timeLock,
    transactionIndex: BigInt(m.transactionIndex.toString()),
    staleTransactionIndex: BigInt(m.staleTransactionIndex.toString()),
    configAuthority: m.configAuthority.toBase58(),
    members: m.members.map((x) => ({ key: x.key.toBase58(), mask: x.permissions.mask })),
  };
}

export function decodeProposal(data: Buffer): ProposalView {
  const [p] = multisig.accounts.Proposal.deserialize(data);
  return { index: p.transactionIndex.toString(), status: p.status.__kind, approved: p.approved.map((k) => k.toBase58()), rejected: p.rejected.map((k) => k.toBase58()), cancelled: p.cancelled.map((k) => k.toBase58()) };
}

export function decodeProgramConfig(data: Buffer) {
  const [c] = multisig.accounts.ProgramConfig.deserialize(data);
  return { treasury: c.treasury, creationFee: BigInt(c.multisigCreationFee.toString()) };
}

export const programConfigPda = () => multisig.getProgramConfigPda({})[0];
export const proposalPda = (multisigPda: PublicKey, transactionIndex: bigint) => multisig.getProposalPda({ multisigPda, transactionIndex })[0];
export const transactionPda = (multisigPda: PublicKey, index: bigint) => multisig.getTransactionPda({ multisigPda, index })[0];
export const MEMBER_PERMISSIONS = { initiate: 1, vote: 2, execute: 4 } as const;
