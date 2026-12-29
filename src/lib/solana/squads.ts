import * as multisig from "@sqds/multisig";
import { ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import type { NetworkId } from "@/lib/env";
import { PRIORITY_MICRO_LAMPORTS, PRIORITY_UNITS } from "./constants";
import { readU64LE } from "./u64";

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

export function buildCreateMultisig(p: { creator: PublicKey; createKey: PublicKey; members: PublicKey[]; threshold: number; treasury: PublicKey; timeLock?: number; network?: NetworkId }) {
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
  // The new vault's own key signs before the wallet does, so the wallet cannot add a priority fee (BUG-121).
  const priority = p.network === "mainnet" ? [ComputeBudgetProgram.setComputeUnitLimit({ units: PRIORITY_UNITS }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS })] : [];
  return { instructions: [...priority, ix], multisigPda, vaultPda: pdas(multisigPda).vault };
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

/**
 * What a proposal really does, read from its transaction account on-chain (never from what its author wrote about it).
 * `to` is a wallet, unless `toTokenAccount` says that only a token account is named and its owner is not stated.
 */
export type ProposalAction =
  | { kind: "sol"; to: string; amount: string }
  | { kind: "spl"; to: string; toTokenAccount: boolean; mint: string; amount: string; decimals: number }
  | { kind: "config" }
  | { kind: "other" };

const startsWith = (data: Buffer, disc: number[]) => data.length > 8 && data.subarray(0, 8).equals(Buffer.from(disc));

/**
 * Decodes the account at `transactionPda`. A plain transfer out of the multisig's first vault is recognised only when the
 * whole message is exactly that; every other message, however similar, is "other". Null: not such an account, or unreadable.
 */
export function decodeProposalAction(raw: Buffer, multisigPda: PublicKey): { action: ProposalAction; creator: string; index: string } | null {
  try {
    if (startsWith(raw, multisig.generated.configTransactionDiscriminator)) {
      const [c] = multisig.accounts.ConfigTransaction.deserialize(raw);
      return c.multisig.equals(multisigPda) ? { action: { kind: "config" }, creator: c.creator.toBase58(), index: c.index.toString() } : null;
    }
    if (startsWith(raw, multisig.generated.batchDiscriminator)) {
      const [b] = multisig.accounts.Batch.deserialize(raw);
      return b.multisig.equals(multisigPda) ? { action: { kind: "other" }, creator: b.creator.toBase58(), index: b.index.toString() } : null;
    }
    if (!startsWith(raw, multisig.generated.vaultTransactionDiscriminator)) return null;
    const [t] = multisig.accounts.VaultTransaction.deserialize(raw);
    if (!t.multisig.equals(multisigPda)) return null;
    return { action: transferOf(t.message, pdas(multisigPda).vault) ?? { kind: "other" }, creator: t.creator.toBase58(), index: t.index.toString() };
  } catch { return null; }
}

type VaultMessage = ReturnType<typeof multisig.accounts.VaultTransaction.deserialize>[0]["message"];
function transferOf(m: VaultMessage, vault: PublicKey): ProposalAction | null {
  if (m.addressTableLookups.length) return null;
  const ixs = m.instructions.map((i) => ({ program: m.accountKeys[i.programIdIndex], keys: [...i.accountIndexes].map((k) => m.accountKeys[k]), data: Buffer.from(i.data) }));
  if (ixs.some((i) => !i.program || i.keys.some((k) => !k))) return null;
  const last = ixs[ixs.length - 1];
  if (ixs.length === 1 && last.program.equals(SystemProgram.programId)) {
    if (last.data.length !== 12 || last.data.readUInt32LE(0) !== 2 || last.keys.length !== 2 || !last.keys[0].equals(vault)) return null;
    return { kind: "sol", to: last.keys[1].toBase58(), amount: readU64LE(last.data, 4).toString() };
  }
  const token = [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].find((p) => last?.program.equals(p));
  // TransferChecked: source, mint, destination, authority; amount and decimals.
  if (!token || ixs.length > 2 || last.data.length !== 10 || last.data[0] !== 12 || last.keys.length !== 4 || !last.keys[3].equals(vault)) return null;
  const [, mint, dest] = last.keys;
  const base = { kind: "spl" as const, mint: mint.toBase58(), amount: readU64LE(last.data, 1).toString(), decimals: last.data[9] };
  if (ixs.length === 1) return { ...base, to: dest.toBase58(), toTokenAccount: true };
  // The account creation before it names the owner; believed only when the owner's own account is the destination.
  const [ata] = ixs;
  if (!ata.program.equals(ASSOCIATED_TOKEN_PROGRAM_ID) || ata.data.length > 1 || (ata.data[0] ?? 0) > 1 || ata.keys.length !== 6) return null;
  const owner = ata.keys[2];
  if (!ata.keys[1].equals(dest) || !ata.keys[3].equals(mint) || !getAssociatedTokenAddressSync(mint, owner, true, token).equals(dest)) return null;
  return { ...base, to: owner.toBase58(), toTokenAccount: false };
}

/** True when a proposal's note says exactly what the chain says. */
export function noteMatches(action: ProposalAction, note: { recipient: string | null; mint: string | null; amount: { toString(): string } | null }) {
  if (note.amount == null || note.recipient == null) return false;
  const same = "to" in action && action.to === note.recipient && action.amount === String(note.amount);
  return same && (action.kind === "spl" ? !action.toTokenAccount && action.mint === note.mint : !note.mint || note.mint === NATIVE_MINT.toBase58());
}

export function decodeProgramConfig(data: Buffer) {
  const [c] = multisig.accounts.ProgramConfig.deserialize(data);
  return { treasury: c.treasury, creationFee: BigInt(c.multisigCreationFee.toString()) };
}

export const programConfigPda = () => multisig.getProgramConfigPda({})[0];
export const proposalPda = (multisigPda: PublicKey, transactionIndex: bigint) => multisig.getProposalPda({ multisigPda, transactionIndex })[0];
export const transactionPda = (multisigPda: PublicKey, index: bigint) => multisig.getTransactionPda({ multisigPda, index })[0];
export const MEMBER_PERMISSIONS = { initiate: 1, vote: 2, execute: 4 } as const;
